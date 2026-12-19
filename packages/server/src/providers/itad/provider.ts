// The ITAD provider: Humble and Fanatical game pages, their preview from the page (the generic
// provider) and their Price in the Store country from IsThereAnyDeal (SPEC §5.3, §5.7.2). The facts it
// relies on are in docs/measurements/I6.md.
import {
  FALLBACK_STORE_COUNTRY_CODE,
  type FetchedPreview,
  type Price,
  toMinorUnits,
} from "@sortpile/core";
import {
  UncachedError,
  type CacheEntry,
  type MetadataCache,
} from "../../cache.ts";
import { hasKey, requireKey, type Env } from "../../env.ts";
import { chunks, PROVIDER_BUSY } from "../../previews.ts";
import { QueueFullError, type ProviderQueues } from "../../queue.ts";
import type { Provider } from "../provider.ts";
import { currentRecorder, recordingFetch } from "../../inspect/recorder.ts";

/** IsThereAnyDeal's API. */
export const ITAD_API_URL = "https://api.isthereanydeal.com";
/** Exact title to game id (no key needed, sent anyway). */
const LOOKUP_TITLE_PATH = "/lookup/id/title/v1";
/** Current Prices of up to `ITAD_BATCH_SIZE` games, per shop and country. */
const PRICES_PATH = "/games/prices/v3";
/** The header the key travels in, never the query string, so no URL or message carries it. */
const KEY_HEADER = "ITAD-API-Key";
const KEY_NAME = "ITAD_API_KEY";

/** Most game ids in one `/games/prices/v3` call. */
export const ITAD_BATCH_SIZE = 200;
/** How long one call to IsThereAnyDeal may take. */
export const ITAD_TIMEOUT_MS = 10_000;
/** How long to wait after a 429 that names no `Retry-After`. */
export const ITAD_DEFAULT_RETRY_AFTER_MS = 60_000;
/** IsThereAnyDeal's shop ids (`/service/shops/v1`). */
export const ITAD_SHOPS = { humble: 37, fanatical: 6 } as const;

const HTTP_TOO_MANY_REQUESTS = 429;
const MS_PER_SECOND = 1000;

/**
 * The keys this provider handles, with the shop that sells them: a Humble store page
 * (`humblebundle.com/store/<slug>`) or a Fanatical game page (`fanatical.com/<language>/game/<slug>`).
 * Bundles and every other page of the two stores stay with the generic provider.
 */
const STORE_PAGES: readonly (readonly [RegExp, number])[] = [
  // `store/search` is the store's search page, not a game's.
  [
    /^url:humblebundle\.com\/store\/(?!search(?:\?|$))[^/?]+(\?.*)?$/,
    ITAD_SHOPS.humble,
  ],
  [
    /^url:fanatical\.com\/[a-z]{2}(-[a-z]{2})?\/game\/[^/?]+(\?.*)?$/,
    ITAD_SHOPS.fanatical,
  ],
];

/** The shop that sells the game of `key`, or undefined when the key isn't one of its game pages. */
export function itadShopOf(key: string): number | undefined {
  return STORE_PAGES.find(([page]) => page.test(key))?.[1];
}

/** Trademark signs: the stores' page titles carry them, IsThereAnyDeal's titles don't. */
const TRADEMARK_SIGNS = /[™®©]/g;
/** Separates a page title from the store's own words: `Guns of Eschaton | Humble Bundle`. */
const TITLE_SEPARATOR = " | ";
/** The sentence some Humble pages wrap the game's title in: `Buy Hades II from the Humble Store`. */
const HUMBLE_SENTENCE = /^Buy (.+) from the Humble Store$/i;

/**
 * The title IsThereAnyDeal is asked for: the page's, without the store's own words or trademark signs.
 * `HELLDIVERS™ 2 | PC Steam Game | Fanatical` is `HELLDIVERS 2`. The lookup takes only exact titles, so
 * a page whose title still differs from IsThereAnyDeal's, colons aside (`withoutColons`), gets no Price.
 */
export function lookupTitleOf(pageTitle: string): string {
  const name = pageTitle.split(TITLE_SEPARATOR, 1)[0] ?? "";
  return name
    .replace(TRADEMARK_SIGNS, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(HUMBLE_SENTENCE, "$1");
}

/**
 * The second title to ask for when the first matched nothing: IsThereAnyDeal has some games without the
 * colon their store shows, such as `Hollow Knight Silksong`.
 */
function withoutColons(title: string): string {
  return title.replaceAll(":", " ").replace(/\s+/g, " ").trim();
}

/** The metadata cache key of a title's IsThereAnyDeal game id. No URL normalizes to it. */
export function itadTitleKey(title: string): string {
  return `itad:title:${title}`;
}

/** A title's IsThereAnyDeal game id, or null when the title matches no game. */
export type ItadGameId = string | null;

export interface ItadProviderOptions {
  /** Fetches the page's own preview: the generic provider. */
  readonly page: Provider;
  /**
   * Where the page's preview is kept, under its own key: the previews cache, where the generic provider
   * would keep it. This provider's entries there are per country, so the page is fetched once for all.
   */
  readonly pageCache: MetadataCache<FetchedPreview>;
  /** The page fetches run on the page provider's queue, so its limits still hold. */
  readonly queues: ProviderQueues;
  /** Where game ids are kept, under `itadTitleKey`. */
  readonly idCache: MetadataCache<ItadGameId>;
  /** Where `ITAD_API_KEY` is read from, on every call. */
  readonly env?: Env;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
  /** Where IsThereAnyDeal's failures are told, replaceable in tests. */
  readonly log?: (message: string) => void;
}

/** The parts of a `/games/prices/v3` entry that are read. */
interface PricesEntry {
  readonly id?: unknown;
  readonly deals?: readonly Deal[];
}

interface Amount {
  readonly amount?: unknown;
  readonly currency?: unknown;
}

interface Deal {
  readonly shop?: { readonly id?: unknown };
  readonly price?: Amount;
  readonly regular?: Amount;
  readonly cut?: unknown;
}

/** An IsThereAnyDeal call that failed. Its message names the call and never the key. */
class ItadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ItadError";
  }
}

/**
 * The ITAD provider. Each entry is the page's preview, from `pageCache` or the page provider, with the
 * Price of that shop's deal in the Store country. No title match, no deal at that shop, or an
 * IsThereAnyDeal failure gives the preview without a Price; a failure is also logged, so it is never
 * silent. Main adds it only when `ITAD_API_KEY` is set: without it, the generic provider keeps these
 * pages, as before I11.
 */
export function createItadProvider(options: ItadProviderOptions): Provider {
  const env = options.env ?? process.env;
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  const now = options.now ?? Date.now;
  // Nothing of an inspection is logged (§12.2).
  const log =
    options.log ??
    ((message) => {
      if (currentRecorder() === undefined) console.error(message);
    });
  const { page, pageCache, queues, idCache } = options;
  /** Until when IsThereAnyDeal asked to be left alone, after a 429. */
  let pausedUntil = Number.NEGATIVE_INFINITY;

  /** The page's preview, or why there is none, cached under the page's own key. */
  async function pagePreview(key: string): Promise<FetchedPreview | Error> {
    const entry = await pageCache.getOrFetch(key, async () => {
      let fetched: ReadonlyMap<string, FetchedPreview | Error>;
      try {
        fetched = await queues.for(page.name).run(() => page.fetchMany([key]));
      } catch (error) {
        if (error instanceof QueueFullError)
          throw new UncachedError(PROVIDER_BUSY);
        throw error;
      }
      const result = fetched.get(key);
      if (result === undefined) throw new Error("The provider gave no preview");
      if (result instanceof Error) throw result;
      return result;
    });
    return previewOrError(entry);
  }

  /** IsThereAnyDeal's JSON answer to a POST. Throws an `ItadError` for any failure. */
  async function post(path: string, body: unknown): Promise<unknown> {
    if (now() < pausedUntil) {
      throw new ItadError("IsThereAnyDeal asked to wait (HTTP 429)");
    }
    let response: Response;
    try {
      response = await fetchFn(new URL(path, ITAD_API_URL), {
        method: "POST",
        headers: {
          [KEY_HEADER]: requireKey(KEY_NAME, env),
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ITAD_TIMEOUT_MS),
      });
    } catch {
      // The error itself isn't quoted: nothing about the request may reach a message.
      throw new ItadError("IsThereAnyDeal didn't answer");
    }
    if (response.status === HTTP_TOO_MANY_REQUESTS) {
      pausedUntil =
        now() + retryAfterMs(response.headers.get("retry-after"), now());
    }
    if (!response.ok) {
      throw new ItadError(`IsThereAnyDeal answered HTTP ${response.status}`);
    }
    try {
      return await response.json();
    } catch {
      throw new ItadError("IsThereAnyDeal's answer wasn't JSON");
    }
  }

  /** The game id of each title, from `idCache` or one lookup for the titles it lacks. */
  async function gameIds(
    titles: ReadonlySet<string>,
  ): Promise<Map<string, ItadGameId>> {
    const ids = new Map<string, ItadGameId>();
    const missing: string[] = [];
    for (const title of titles) {
      const cached = idCache.get(itadTitleKey(title));
      if (cached?.ok === true) ids.set(title, cached.preview);
      else missing.push(title);
    }
    if (missing.length === 0) return ids;
    const answer = await post(LOOKUP_TITLE_PATH, missing);
    if (typeof answer !== "object" || answer === null) {
      throw new ItadError("IsThereAnyDeal gave no title lookup");
    }
    for (const title of missing) {
      const id: unknown = Object.hasOwn(answer, title)
        ? (answer as Record<string, unknown>)[title]
        : null;
      const gameId = typeof id === "string" && id !== "" ? id : null;
      idCache.put(itadTitleKey(title), { ok: true, preview: gameId });
      ids.set(title, gameId);
    }
    return ids;
  }

  /** The Price of each game that has a deal at `shop` in `country`, by game id. */
  async function shopPrices(
    shop: number,
    gameIds: readonly string[],
    country: string,
    fetchedAt: number,
  ): Promise<Map<string, Price>> {
    const prices = new Map<string, Price>();
    for (const batch of chunks(gameIds, ITAD_BATCH_SIZE)) {
      const path = `${PRICES_PATH}?${new URLSearchParams({
        country,
        shops: String(shop),
        // `vouchers` stays unset, so off: the store's own Price, without a voucher code's discount.
      }).toString()}`;
      const answer = await post(path, batch);
      if (!Array.isArray(answer)) {
        throw new ItadError("IsThereAnyDeal gave no prices");
      }
      for (const entry of answer as PricesEntry[]) {
        if (typeof entry.id !== "string" || !Array.isArray(entry.deals))
          continue;
        const deal = entry.deals.find((d) => d.shop?.id === shop);
        const price =
          deal === undefined ? undefined : priceOf(deal, fetchedAt, country);
        if (price !== undefined) prices.set(entry.id, price);
      }
    }
    return prices;
  }

  return {
    name: "itad",
    maxBatch: ITAD_BATCH_SIZE,
    handles: (key) => itadShopOf(key) !== undefined,
    countryFor: (requested) => requested ?? FALLBACK_STORE_COUNTRY_CODE,
    async fetchMany(keys, requested) {
      const country = requested ?? FALLBACK_STORE_COUNTRY_CODE;
      const results = new Map<string, FetchedPreview | Error>();
      const pages = await Promise.all(
        keys.map(async (key) => [key, await pagePreview(key)] as const),
      );
      const found = new Map<string, FetchedPreview>();
      for (const [key, preview] of pages) {
        if (preview instanceof Error) results.set(key, preview);
        else found.set(key, preview);
      }
      if (found.size === 0) return results;

      const fetchedAt = now();
      /** The Price of each key that has one. */
      const prices = new Map<string, Price>();
      /** Set when IsThereAnyDeal failed: the web app then keeps the Price it had (§5.7.6). */
      let priceFailed = false;
      if (hasKey(KEY_NAME, env)) {
        try {
          const titles = new Map<string, string>(); // key → lookup title
          for (const [key, preview] of found) {
            const title = lookupTitleOf(preview.title);
            if (title !== "") titles.set(key, title);
          }
          const ids = await gameIds(new Set(titles.values()));
          const retries = new Map<string, string>(); // unmatched title → the same without colons
          for (const [title, id] of ids) {
            const retry = withoutColons(title);
            if (id === null && retry !== title && retry !== "")
              retries.set(title, retry);
          }
          if (retries.size > 0) {
            const retried = await gameIds(new Set(retries.values()));
            for (const [title, retry] of retries)
              ids.set(title, retried.get(retry) ?? null);
          }
          for (const shop of Object.values(ITAD_SHOPS)) {
            const keysOfShop = [...titles].flatMap(([key, title]) => {
              const id = ids.get(title);
              return itadShopOf(key) === shop && typeof id === "string"
                ? [[key, id] as const]
                : [];
            });
            if (keysOfShop.length === 0) continue;
            const byId = await shopPrices(
              shop,
              [...new Set(keysOfShop.map(([, id]) => id))],
              country,
              fetchedAt,
            );
            for (const [key, id] of keysOfShop) {
              const price = byId.get(id);
              if (price !== undefined) prices.set(key, price);
            }
          }
        } catch (error) {
          // The previews stay, without a new Price: a wrong Price is worse than none, and so is silence.
          prices.clear();
          priceFailed = true;
          log(
            `sortpile could not get Prices from IsThereAnyDeal: ${
              error instanceof ItadError ? error.message : "unexpected answer"
            }`,
          );
        }
      } else {
        log(
          `sortpile has no ${KEY_NAME}, so it gets no Prices from IsThereAnyDeal`,
        );
      }

      for (const [key, preview] of found) {
        // Only IsThereAnyDeal's Price: one the page gave would be the server's country's, not the Store
        // country's (§5.7.2).
        const { price: _pagePrice, ...page } = preview;
        void _pagePrice;
        const price = prices.get(key);
        results.set(key, {
          ...page,
          ...(price === undefined ? {} : { price }),
          ...(priceFailed ? { priceFailed: true as const } : {}),
          country,
          fetchedAt,
        });
      }
      return results;
    },
  };
}

/** A cache entry as a preview, or as the error that is cached the same way (or not cached) again. */
function previewOrError(
  entry: CacheEntry<FetchedPreview>,
): FetchedPreview | Error {
  if (entry.ok) return entry.preview;
  return entry.uncached === true
    ? new UncachedError(entry.error)
    : new Error(entry.error);
}

/**
 * A deal's Price in the Store country, in whole minor units of its currency, or undefined when its
 * amount isn't a number. `regular` is the original amount only during a discount (`cut > 0`).
 */
function priceOf(
  deal: Deal,
  fetchedAt: number,
  country: string,
): Price | undefined {
  const currency = deal.price?.currency;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency))
    return undefined;
  const amount = minorUnitsOf(deal.price?.amount, currency);
  if (amount === undefined) return undefined;
  const discounted = typeof deal.cut === "number" && deal.cut > 0;
  const originalAmount =
    discounted && deal.regular?.currency === currency
      ? minorUnitsOf(deal.regular.amount, currency)
      : undefined;
  return {
    amount,
    currency,
    ...(originalAmount === undefined || originalAmount <= amount
      ? {}
      : { originalAmount }),
    fetchedAt,
    country,
  };
}

/**
 * An amount in major units (`44.99`) in whole minor units of the currency (`4499`). Read from `amount`
 * rather than `amountInt`, whose digits for a currency without cents the docs don't state.
 */
function minorUnitsOf(amount: unknown, currency: string): number | undefined {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)
    return undefined;
  const minor = toMinorUnits(amount, currency);
  return Number.isSafeInteger(minor) ? minor : undefined;
}

/** How long a 429's `Retry-After` asks to wait: seconds, or an HTTP date. */
function retryAfterMs(header: string | null, now: number): number {
  if (header !== null) {
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * MS_PER_SECOND;
    const date = Date.parse(trimmed);
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  return ITAD_DEFAULT_RETRY_AFTER_MS;
}
