// The Steam provider: store pages' previews and Provider tags from `IStoreBrowseService/GetItems`
// and Prices (SPEC §5.3, §5.7.2, §12.4). The facts it relies on are in docs/measurements/T2.md and
// prices.md.
import {
  currencyDigits,
  SITE_NAMES,
  storeCountryOf,
  type FetchedPreview,
  type DeckCompatibility,
  type Price,
  type ProductKind,
  type StoreCountry,
  type StoreFacts,
  type StorePlatform,
} from "@sortpile/core";
import { UncachedError, type MetadataCache } from "../../cache.ts";
import type { Provider } from "../provider.ts";
import { recordingFetch } from "../../inspect/recorder.ts";

/** Most appids in one GetItems call (§12.4). Calls of up to 261 worked; GET's URL length is the limit. */
export const STEAM_BATCH_SIZE = 200;
/**
 * The country asked for when a request sends none: GetItems answers nothing without one. The country
 * sets the Prices and what is visible, not the rest of the preview.
 */
export const STEAM_COUNTRY_CODE = "US";
/** The minor units digits of GetItems' `*_in_cents` amounts: hundredths in every currency, ¥1,400 is 140000. */
const STEAM_AMOUNT_DIGITS = 2;
/** The language of names, descriptions, review labels and tag names. */
export const STEAM_LANGUAGE = "english";
/** Most Provider tags per game, heaviest first. */
export const STEAM_TAG_COUNT = 20;
/** How long one call to Steam may take. */
export const STEAM_TIMEOUT_MS = 10_000;
/** The time zone Steam's release days are counted in. */
export const STEAM_TIME_ZONE = "America/Los_Angeles";

const GET_ITEMS_URL =
  "https://api.steampowered.com/IStoreBrowseService/GetItems/v1";
const GET_TAG_LIST_URL =
  "https://api.steampowered.com/IStoreService/GetTagList/v1";
/** Prefixed to `assets.asset_url_format`, whose `${FILENAME}` becomes the asset's path. */
const ASSET_BASE_URL =
  "https://shared.akamai.steamstatic.com/store_item_assets/";
const FILENAME_PLACEHOLDER = "${FILENAME}";
/** GetItems' `success` for an entry it found. */
const SUCCESS = 1;

/** GetItems' `type`, Steam's kind of product, in words; any other value is `other`. */
const PRODUCT_KINDS: ReadonlyMap<number, ProductKind> = new Map([
  [0, "game"],
  [4, "dlc"],
  [6, "software"],
  [11, "soundtrack"],
]);

/** GetItems' `platforms.steam_deck_compat_category`, in words; any other value is left out. */
const DECK_COMPATIBILITIES: ReadonlyMap<number, DeckCompatibility> = new Map([
  [3, "verified"],
  [2, "playable"],
  [1, "unsupported"],
  [0, "untested"],
]);

/** The `platforms` flags of each platform, in `storePlatforms`' order. */
const PLATFORM_FLAGS: readonly (readonly [
  StorePlatform,
  "windows" | "mac" | "steamos_linux",
])[] = [
  ["windows", "windows"],
  ["mac", "mac"],
  ["linux", "steamos_linux"],
];

const KEY_PREFIX = "steam:app:";
const STEAM_KEY = /^steam:app:(\d+)$/;

/** The metadata cache key of the tag names in `language`. No URL normalizes to it. */
export function tagNamesKey(language: string): string {
  return `steam:tags:${language}`;
}

/** Tag names by tag id, as decimal text. */
export type SteamTagNames = Readonly<Record<string, string>>;

/** The answer when an appid isn't on the store, or isn't visible in the country asked for. */
export const NOT_ON_STORE = "Steam has no store page for this app";

export interface SteamProviderOptions {
  /** Where the tag names are kept, under `tagNamesKey`. */
  readonly tagCache: MetadataCache<SteamTagNames>;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** Replaceable in tests. */
  readonly batchSize?: number;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

/** The parts of a GetItems entry that are read. Everything may be missing. */
interface StoreItem {
  readonly id?: number;
  readonly success?: number;
  readonly name?: string;
  readonly release?: {
    readonly steam_release_date?: number;
    readonly coming_soon_display?: string;
  };
  readonly reviews?: {
    readonly summary_filtered?: {
      readonly review_count?: number;
      readonly percent_positive?: number;
      readonly review_score_label?: string;
    };
  };
  readonly basic_info?: { readonly short_description?: string };
  readonly assets?: {
    readonly asset_url_format?: string;
    readonly header?: string;
  };
  readonly tags?: readonly { readonly tagid?: number }[];
  readonly is_free?: boolean;
  /** Steam's kind of product. */
  readonly type?: number;
  /** Like every flag GetItems gives, missing when false. */
  readonly is_early_access?: boolean;
  readonly is_coming_soon?: boolean;
  /** Only with `include_platforms`. Each platform's flag is missing when false. */
  readonly platforms?: {
    readonly windows?: boolean;
    readonly mac?: boolean;
    readonly steamos_linux?: boolean;
    readonly vr_support?: {
      readonly vrhmd?: boolean;
      readonly vrhmd_only?: boolean;
    };
    readonly steam_deck_compat_category?: number;
  };
  /** Missing for a game related to nothing. A demo's own entry has a `parent_appid` instead. */
  readonly related_items?: { readonly demo_appid?: readonly number[] };
  /** Missing for a free game, and for one that can't be bought. Amounts are decimal text. */
  readonly best_purchase_option?: {
    readonly final_price_in_cents?: string;
    /** Only during a discount. */
    readonly original_price_in_cents?: string;
  };
}

export function createSteamProvider(options: SteamProviderOptions): Provider {
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  const now = options.now ?? Date.now;
  const tagCache = options.tagCache;

  /** The body of a GET to Steam as JSON. Every failure is passing, so it throws an `UncachedError`. */
  async function getJson(url: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchFn(url, {
        signal: AbortSignal.timeout(STEAM_TIMEOUT_MS),
      });
    } catch {
      throw new UncachedError("Steam didn't answer. Ask again later");
    }
    if (!response.ok) {
      throw new UncachedError(
        `Steam answered HTTP ${response.status}. Ask again later`,
      );
    }
    try {
      return await response.json();
    } catch {
      throw new UncachedError("Steam's answer wasn't JSON. Ask again later");
    }
  }

  async function fetchTagNames(): Promise<SteamTagNames> {
    const url = new URL(GET_TAG_LIST_URL);
    url.searchParams.set("language", STEAM_LANGUAGE);
    const tags = responseOf(await getJson(url.href))?.["tags"];
    if (!Array.isArray(tags)) {
      throw new UncachedError("Steam gave no tag list. Ask again later");
    }
    const names: Record<string, string> = {};
    for (const tag of tags as { tagid?: unknown; name?: unknown }[]) {
      if (typeof tag.tagid === "number" && typeof tag.name === "string") {
        names[String(tag.tagid)] = tag.name;
      }
    }
    return names;
  }

  /** The tag names, from the cache or from Steam. A failure isn't cached, so the next batch tries again. */
  async function tagNames(): Promise<SteamTagNames> {
    const entry = await tagCache.getOrFetch(
      tagNamesKey(STEAM_LANGUAGE),
      fetchTagNames,
    );
    if (!entry.ok) throw new UncachedError(entry.error);
    return entry.preview;
  }

  async function fetchItems(
    appids: readonly number[],
    country: string,
  ): Promise<StoreItem[]> {
    const url = new URL(GET_ITEMS_URL);
    url.searchParams.set(
      "input_json",
      JSON.stringify({
        ids: appids.map((appid) => ({ appid })),
        context: { language: STEAM_LANGUAGE, country_code: country },
        data_request: {
          include_assets: true,
          include_release: true,
          include_reviews: true,
          include_basic_info: true,
          include_tag_count: STEAM_TAG_COUNT,
          include_platforms: true,
        },
      }),
    );
    // A request Steam refuses, such as one without a country, still answers HTTP 200, with no items.
    const items = responseOf(await getJson(url.href))?.["store_items"];
    if (!Array.isArray(items)) {
      throw new UncachedError("Steam gave no store items. Ask again later");
    }
    return items as StoreItem[];
  }

  return {
    name: "steam",
    maxBatch: options.batchSize ?? STEAM_BATCH_SIZE,
    handles: (key) => STEAM_KEY.test(key),
    countryFor: (requested) => steamCountryOf(requested).code,
    async fetchMany(keys, requested) {
      const country = steamCountryOf(requested);
      const results = new Map<string, FetchedPreview | Error>();
      const appids = keys.flatMap((key) => {
        const appid = appidOf(key);
        if (appid === undefined) results.set(key, new Error("Not a Steam key"));
        return appid === undefined ? [] : [appid];
      });
      if (appids.length === 0) return results;

      let items: StoreItem[];
      let names: SteamTagNames;
      try {
        [items, names] = await Promise.all([
          fetchItems(appids, country.code),
          tagNames(),
        ]);
      } catch (error) {
        // The whole batch failed for a passing reason: none of it is cached.
        const failure =
          error instanceof Error ? error : new Error(String(error));
        for (const appid of appids) results.set(KEY_PREFIX + appid, failure);
        return results;
      }

      // Entries are matched by `id`: a missing appid's entry has `appid: 0`.
      const byId = new Map<number, StoreItem>();
      for (const item of items) {
        if (typeof item.id === "number") byId.set(item.id, item);
      }
      const fetchedAt = now();
      for (const appid of appids) {
        const item = byId.get(appid);
        results.set(
          KEY_PREFIX + appid,
          item === undefined || item.success !== SUCCESS || !item.name
            ? new Error(NOT_ON_STORE)
            : previewOf(item, item.name, names, fetchedAt, country),
        );
      }
      return results;
    },
  };
}

function appidOf(key: string): number | undefined {
  const digits = STEAM_KEY.exec(key)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

/** The `response` object of a Steam answer, or undefined when there is none. */
function responseOf(body: unknown): Record<string, unknown> | undefined {
  const response: unknown =
    typeof body === "object" && body !== null
      ? (body as { response?: unknown }).response
      : undefined;
  return typeof response === "object" && response !== null
    ? (response as Record<string, unknown>)
    : undefined;
}

function previewOf(
  item: StoreItem,
  title: string,
  names: SteamTagNames,
  fetchedAt: number,
  country: StoreCountry,
): FetchedPreview {
  const imageUrl = headerUrlOf(item);
  const reviews = item.reviews?.summary_filtered;
  // No reviews is no rating, not a rating of 0%.
  const reviewed =
    (reviews?.review_count ?? 0) > 0 &&
    typeof reviews?.percent_positive === "number";
  const releaseDate = releaseDateOf(item.release);
  const description = item.basic_info?.short_description;
  const price = priceOf(item, fetchedAt, country);
  // A tag Steam added after the tag names were cached has no name yet, and is left out until they're fetched again.
  const providerTags = (item.tags ?? []).flatMap((tag) => {
    const name = tag.tagid === undefined ? undefined : names[String(tag.tagid)];
    return name === undefined ? [] : [name];
  });
  return {
    title,
    site: SITE_NAMES.steam,
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(reviewed ? { rating: reviews.percent_positive } : {}),
    ...(reviewed && reviews.review_score_label
      ? { ratingLabel: reviews.review_score_label }
      : {}),
    ...(releaseDate === undefined ? {} : { releaseDate }),
    ...(description ? { description } : {}),
    ...(price === undefined ? {} : { price }),
    country: country.code,
    storeFacts: storeFactsOf(item),
    fetchedAt,
    providerTags,
  };
}

/**
 * The store facts of an entry GetItems found (§10.1). GetItems leaves out what is false, so a missing
 * `is_early_access` is a game not in Early Access, and a missing `demo_appid` one without a demo; but
 * without `platforms` nothing is known of the platforms, the Steam Deck or VR, so those are left out.
 */
function storeFactsOf(item: StoreItem): StoreFacts {
  const { platforms } = item;
  const deck =
    platforms?.steam_deck_compat_category === undefined
      ? undefined
      : DECK_COMPATIBILITIES.get(platforms.steam_deck_compat_category);
  return {
    ...(platforms === undefined
      ? {}
      : {
          platforms: PLATFORM_FLAGS.flatMap(([platform, flag]) =>
            platforms[flag] === true ? [platform] : [],
          ),
          vrOnly: platforms.vr_support?.vrhmd_only === true,
          vrSupported:
            platforms.vr_support?.vrhmd === true ||
            platforms.vr_support?.vrhmd_only === true,
        }),
    ...(deck === undefined ? {} : { deckCompatibility: deck }),
    earlyAccess: item.is_early_access === true,
    comingSoon: item.is_coming_soon === true,
    hasDemo: (item.related_items?.demo_appid?.length ?? 0) > 0,
    ...(typeof item.type === "number"
      ? { productKind: PRODUCT_KINDS.get(item.type) ?? "other" }
      : {}),
  };
}

/**
 * The Store country GetItems is asked for: the request's, or `STEAM_COUNTRY_CODE` when it sent none. A
 * country the Store country table leaves out pays the standard USD prices, the fallback's (core's
 * `storeCountryOf`), so it is asked as that one and shares its cache entries.
 */
function steamCountryOf(requested: string | undefined): StoreCountry {
  return storeCountryOf(requested ?? STEAM_COUNTRY_CODE);
}

/**
 * The Price in the country (§5.7.2), in its currency from the Store country table, since GetItems names
 * none. A free game costs 0; a game that is neither free nor for sale has none.
 */
function priceOf(
  item: StoreItem,
  fetchedAt: number,
  country: StoreCountry,
): Price | undefined {
  const { currency, code } = country;
  const option = item.best_purchase_option;
  const amount = minorUnitsOf(option?.final_price_in_cents, currency);
  if (amount === undefined) {
    return item.is_free === true
      ? { amount: 0, currency, fetchedAt, country: code }
      : undefined;
  }
  const originalAmount = minorUnitsOf(
    option?.original_price_in_cents,
    currency,
  );
  return {
    amount,
    currency,
    ...(originalAmount === undefined ? {} : { originalAmount }),
    fetchedAt,
    country: code,
  };
}

/** A GetItems amount, hundredths as decimal text, in whole minor units of the currency; undefined when it isn't one. */
function minorUnitsOf(
  hundredths: string | undefined,
  currency: string,
): number | undefined {
  if (hundredths === undefined || !/^\d+$/.test(hundredths)) return undefined;
  const amount = Math.round(
    Number(hundredths) * 10 ** (currencyDigits(currency) - STEAM_AMOUNT_DIGITS),
  );
  return Number.isSafeInteger(amount) ? amount : undefined;
}

/**
 * The header image, built from the fields: newer games keep it under a hashed path
 * (`<hash>/header.jpg`), older ones at `header.jpg`.
 */
function headerUrlOf(item: StoreItem): string | undefined {
  const format = item.assets?.asset_url_format;
  const header = item.assets?.header;
  if (!format?.includes(FILENAME_PLACEHOLDER) || !header) return undefined;
  return ASSET_BASE_URL + format.replace(FILENAME_PLACEHOLDER, header);
}

/** How much of `steam_release_date` each `coming_soon_display` vouches for, as ISO date text. */
const DATE_LENGTHS: ReadonlyMap<string, number> = new Map([
  ["date_full", "YYYY-MM-DD".length],
  ["date_month", "YYYY-MM".length],
  // A quarter has no ISO form, and its date is only somewhere inside it.
  ["date_quarter", "YYYY".length],
  ["date_year", "YYYY".length],
]);

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: STEAM_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * The release date, as precise as Steam says it is. A released game has no `coming_soon_display` and
 * a real day. An unreleased one may have a month, a quarter, a year, or no date (`text_comingsoon`,
 * `text_tba`), which gives none.
 */
function releaseDateOf(release: StoreItem["release"]): string | undefined {
  const seconds = release?.steam_release_date;
  if (typeof seconds !== "number") return undefined;
  const length = DATE_LENGTHS.get(release?.coming_soon_display ?? "date_full");
  if (length === undefined) return undefined;
  // `en-CA` writes dates as YYYY-MM-DD.
  return dayFormat.format(seconds * 1000).slice(0, length);
}
