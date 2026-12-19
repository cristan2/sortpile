// The GOG provider: GOG game pages (`gog:slug:` keys), their preview from the page (the generic
// provider) and their Price in the Store country from GOG's public `api.gog.com` (SPEC §5.3, §5.7.2).
// The facts it relies on are in docs/measurements/G1.md §3 and §4.1.
import {
  FALLBACK_STORE_COUNTRY_CODE,
  isGogSlugKey,
  storeCountryOf,
  toMinorUnits,
  type FetchedPreview,
  type Price,
} from "@sortpile/core";
import {
  UncachedError,
  type CacheEntry,
  type MetadataCache,
} from "../../cache.ts";
import { chunks, PROVIDER_BUSY } from "../../previews.ts";
import { QueueFullError, type ProviderQueues } from "../../queue.ts";
import type { Provider } from "../provider.ts";
import { currentRecorder, recordingFetch } from "../../inspect/recorder.ts";

/** GOG's Prices of up to `GOG_PRICES_BATCH_SIZE` products in one country. */
export const GOG_PRICES_URL = "https://api.gog.com/products/prices";
/** Most product ids in one Prices call *(default)*: G1 measured 100 answering all 100. */
export const GOG_PRICES_BATCH_SIZE = 100;
/** How long one Prices call may take. */
export const GOG_TIMEOUT_MS = 10_000;
/**
 * The decimals of every amount GOG's Prices answer, whatever the currency: `"877800 JPY"` is ¥8,778
 * (G1 §4.1).
 */
const GOG_AMOUNT_DIGITS = 2;

/** The metadata cache key of the currencies GOG sells a country in. No URL normalizes to it. */
export function gogCurrenciesKey(country: string): string {
  return `gog:currencies:${country}`;
}

/** The currencies GOG sells a country in, in the order its answer gave them. */
export type GogCurrencies = readonly string[];

/**
 * The currency GOG is asked in for a country: the Store country table's when GOG sells the country in it
 * (EUR for Romania, which compares directly with Steam's), otherwise GOG's first. Undefined when GOG
 * named none. Never one the country isn't sold in: GOG answers that with HTTP 400.
 */
export function gogCurrencyFor(
  country: string,
  sold: GogCurrencies,
): string | undefined {
  const preferred = storeCountryOf(country).currency;
  return sold.includes(preferred) ? preferred : sold[0];
}

export interface GogProviderOptions {
  /** Fetches the page's own preview and product id: the generic provider. */
  readonly page: Provider;
  /**
   * Where the page's preview is kept, under its own key: the previews cache, where the generic provider
   * would keep it. This provider's entries there are per country, so the page is fetched once for all.
   */
  readonly pageCache: MetadataCache<FetchedPreview>;
  /** The page fetches run on the page provider's queue, so its limits still hold. */
  readonly queues: ProviderQueues;
  /** Where each country's currencies are kept, under `gogCurrenciesKey`. */
  readonly currencyCache: MetadataCache<GogCurrencies>;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
  /** Where GOG's failures are told, replaceable in tests. */
  readonly log?: (message: string) => void;
}

/** The parts of a Prices answer that are read. */
interface PricesAnswer {
  readonly _embedded?: { readonly items?: readonly PricesItem[] };
}

interface PricesItem {
  readonly _embedded?: {
    readonly prices?: readonly GogPrice[];
    readonly product?: { readonly id?: unknown };
  };
}

interface GogPrice {
  readonly currency?: { readonly code?: unknown };
  readonly basePrice?: unknown;
  readonly finalPrice?: unknown;
}

/** GOG's answer to a currency the country isn't sold in (G1 §4.1). */
const UNSUPPORTED_CURRENCY = "UNSUPPORTED_CURRENCY_FOR_COUNTRY";

/** A GOG Prices call that failed. Its message names the call, never a URL. */
class GogError extends Error {
  /** GOG's own `reason`, when its error answer gave one. */
  readonly reason: string | undefined;
  constructor(message: string, reason?: string) {
    super(reason === undefined ? message : `${message}: ${reason}`);
    this.name = "GogError";
    this.reason = reason;
  }
}

/**
 * The GOG provider. Each entry is the page's preview, from `pageCache` or the page provider, with GOG's
 * Price in the Store country. A page without a product id, or a product GOG doesn't sell in that country,
 * gives the preview without a Price; a failed Prices call gives the pages it asked about marked
 * `priceFailed`, and is logged,
 * so it is never silent. The page's own Price is always dropped: it is the server's country's (§5.7.2).
 */
export function createGogProvider(options: GogProviderOptions): Provider {
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  const now = options.now ?? Date.now;
  // Nothing of an inspection is logged (§12.2).
  const log =
    options.log ??
    ((message) => {
      if (currentRecorder() === undefined) console.error(message);
    });
  const { page, pageCache, queues, currencyCache } = options;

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

  /** GOG's answer for `ids` in `country`, in `currency` or, without it, in every currency it sells. */
  async function askPrices(
    ids: readonly string[],
    country: string,
    currency: string | undefined,
  ): Promise<readonly PricesItem[]> {
    const params = new URLSearchParams({
      ids: ids.join(","),
      countryCode: country,
    });
    if (currency !== undefined) params.set("currency", currency);
    let response: Response;
    try {
      response = await fetchFn(`${GOG_PRICES_URL}?${params.toString()}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(GOG_TIMEOUT_MS),
      });
    } catch {
      throw new GogError("GOG didn't answer");
    }
    if (!response.ok) {
      throw new GogError(
        `GOG answered HTTP ${response.status}`,
        await reasonOf(response),
      );
    }
    let answer: PricesAnswer;
    try {
      answer = (await response.json()) as PricesAnswer;
    } catch {
      throw new GogError("GOG's answer wasn't JSON");
    }
    const items = answer?._embedded?.items;
    if (!Array.isArray(items)) throw new GogError("GOG gave no prices");
    return items;
  }

  /** The Price of each product GOG sells in `country`, by product id. */
  async function countryPrices(
    ids: readonly string[],
    country: string,
    fetchedAt: number,
  ): Promise<Map<string, Price>> {
    const prices = new Map<string, Price>();
    const cached = currencyCache.get(gogCurrenciesKey(country));
    let currency =
      cached?.ok === true ? gogCurrencyFor(country, cached.preview) : undefined;
    for (const batch of chunks(ids, GOG_PRICES_BATCH_SIZE)) {
      // Until the country's currencies are known, ask without one: the answer gives them all.
      let items: readonly PricesItem[];
      try {
        items = await askPrices(batch, country, currency);
      } catch (error) {
        // GOG stopped selling the country in the cached currency: learn its currencies again.
        if (
          currency === undefined ||
          !(error instanceof GogError && error.reason === UNSUPPORTED_CURRENCY)
        )
          throw error;
        // Forget the refused list now, so an answer that names no currency doesn't leave it cached.
        currencyCache.put(gogCurrenciesKey(country), { ok: true, preview: [] });
        currency = undefined;
        items = await askPrices(batch, country, currency);
      }
      if (currency === undefined) {
        const sold = currenciesOf(items);
        if (sold.length === 0) continue; // None of these is sold there: nothing learned.
        currencyCache.put(gogCurrenciesKey(country), {
          ok: true,
          preview: sold,
        });
        currency = gogCurrencyFor(country, sold);
      }
      for (const item of items) {
        const id = item._embedded?.product?.id;
        const entry = item._embedded?.prices?.find(
          (p) => p.currency?.code === currency,
        );
        const price =
          entry === undefined || currency === undefined
            ? undefined
            : priceOf(entry, currency, fetchedAt, country);
        if (
          (typeof id === "number" || typeof id === "string") &&
          price !== undefined
        ) {
          prices.set(String(id), price);
        }
      }
    }
    return prices;
  }

  return {
    name: "gog",
    maxBatch: GOG_PRICES_BATCH_SIZE,
    handles: isGogSlugKey,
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
      const ids = [
        ...new Set(
          [...found.values()].flatMap((p) =>
            p.gogProductId === undefined ? [] : [p.gogProductId],
          ),
        ),
      ];
      let prices = new Map<string, Price>();
      /** Set when GOG failed: the web app then keeps the Price it had (§5.7.6). */
      let priceFailed = false;
      if (ids.length > 0) {
        try {
          prices = await countryPrices(ids, country, fetchedAt);
        } catch (error) {
          // The previews stay, without a new Price: a wrong Price is worse than none, and so is silence.
          prices.clear();
          priceFailed = true;
          log(
            `sortpile could not get Prices from GOG: ${
              error instanceof GogError ? error.message : "unexpected answer"
            }`,
          );
        }
      }

      for (const [key, preview] of found) {
        // Only GOG's Price for the Store country: the page's is the server's country's (§5.7.2).
        const { price: _pagePrice, ...rest } = preview;
        void _pagePrice;
        const price =
          preview.gogProductId === undefined
            ? undefined
            : prices.get(preview.gogProductId);
        // A page without a product id was never asked about, so GOG's failure isn't its own.
        const failed = priceFailed && preview.gogProductId !== undefined;
        results.set(key, {
          ...rest,
          ...(price === undefined ? {} : { price }),
          ...(failed ? { priceFailed: true as const } : {}),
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

/** The `reason` of a GOG error answer (`UNSUPPORTED_CURRENCY_FOR_COUNTRY`), if it gave one. */
async function reasonOf(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    const reason =
      typeof body === "object" && body !== null && "reason" in body
        ? body.reason
        : undefined;
    return typeof reason === "string" && /^[A-Z_]+$/.test(reason)
      ? reason
      : undefined;
  } catch {
    return undefined;
  }
}

/** The currencies an answer without `currency` gives, in its order, each once. */
function currenciesOf(items: readonly PricesItem[]): string[] {
  const codes = new Set<string>();
  for (const item of items) {
    for (const price of item._embedded?.prices ?? []) {
      const code = price.currency?.code;
      if (typeof code === "string" && /^[A-Z]{3}$/.test(code)) codes.add(code);
    }
  }
  return [...codes];
}

/**
 * One of GOG's Prices in whole minor units of its currency, or undefined when its amount isn't one.
 * `basePrice` is the original amount only when it is more than `finalPrice`: equal means no discount.
 */
function priceOf(
  entry: GogPrice,
  currency: string,
  fetchedAt: number,
  country: string,
): Price | undefined {
  const amount = minorUnitsOf(entry.finalPrice, currency);
  if (amount === undefined) return undefined;
  const base = minorUnitsOf(entry.basePrice, currency);
  return {
    amount,
    currency,
    ...(base !== undefined && base > amount ? { originalAmount: base } : {}),
    fetchedAt,
    country,
  };
}

/**
 * A GOG amount (`"7155 RON"`, always with two decimals) in whole minor units of the currency as a Price
 * counts them: 7155 for RON, 8778 for `"877800 JPY"`. Undefined unless it is in `currency`.
 */
export function minorUnitsOf(
  value: unknown,
  currency: string,
): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^(\d+) ([A-Z]{3})$/.exec(value.trim());
  if (match === null || match[2] !== currency) return undefined;
  const minor = toMinorUnits(
    Number(match[1]) / 10 ** GOG_AMOUNT_DIGITS,
    currency,
  );
  return Number.isSafeInteger(minor) ? minor : undefined;
}
