// `POST /api/previews` (SPEC §12.2): every URL's Preview, from the cache or from its provider.
import {
  isCountryCode,
  MAX_PREVIEW_URL_LENGTH,
  MAX_PREVIEW_URLS,
  normalizeUrl,
  type FetchedPreview,
  type PreviewError,
  type PreviewResult,
  type PreviewsRequest,
} from "@sortpile/core";
import { UncachedError, type CacheEntry, type MetadataCache } from "./cache.ts";
import type { Provider } from "./providers/provider.ts";
import { QueueFullError, type ProviderQueues } from "./queue.ts";

/**
 * Most keys one request may send to providers. The rest of its misses answer `retryLater`, so one
 * request can't hold a response open for minutes or fill every queue. At the generic provider's 4
 * fetches at a time and up to 5 s each, 50 misses take at most about a minute.
 */
export const MAX_MISSES_PER_REQUEST = 50;

/** The answer for a miss over `MAX_MISSES_PER_REQUEST`. */
export const TOO_MANY_MISSES =
  "Not fetched: too many new URLs in one request. Ask again later";
/** The answer for a miss whose provider's queue is full. */
export const PROVIDER_BUSY = "The server is busy. Ask again later";

export interface PreviewServices {
  readonly cache: MetadataCache<FetchedPreview>;
  readonly queues: ProviderQueues;
  /** Asked in order; the first that handles a key fetches it. */
  readonly providers: readonly Provider[];
}

/** The request body, or why it is refused. */
export function parsePreviewsRequest(
  body: unknown,
): PreviewsRequest | PreviewError {
  const urls: unknown =
    typeof body === "object" && body !== null
      ? (body as { urls?: unknown }).urls
      : undefined;
  if (!Array.isArray(urls)) {
    return { error: "The body must be { urls: string[] }" };
  }
  if (urls.length > MAX_PREVIEW_URLS) {
    return { error: `At most ${MAX_PREVIEW_URLS} URLs per request` };
  }
  for (const url of urls) {
    if (typeof url !== "string") {
      return { error: "Every URL must be a string" };
    }
    if (url.length > MAX_PREVIEW_URL_LENGTH) {
      return {
        error: `A URL may be at most ${MAX_PREVIEW_URL_LENGTH} characters`,
      };
    }
  }
  const country: unknown = (body as { country?: unknown }).country;
  if (country === undefined) return { urls: urls as string[] };
  if (!isCountryCode(country)) {
    return { error: "The country must be a two-letter code, such as RO" };
  }
  return { urls: urls as string[], country };
}

/** A key to fetch, waiting for its batch. */
interface Waiting {
  readonly resolve: (preview: FetchedPreview) => void;
  readonly reject: (error: Error) => void;
}

/**
 * The Preview, or why there is none, for every distinct URL in `urls`.
 *
 * URLs are normalized, and each key is answered from the cache or fetched once, even when several URLs
 * or several concurrent requests share it. Misses are grouped by provider, cut into the provider's
 * batches, and each batch runs as one task on the provider's queue. Results, failures included, are
 * cached. A key no provider handles, a miss over `MAX_MISSES_PER_REQUEST`, and a miss refused by a
 * full queue get an error that isn't cached; the last two are marked `retryLater`.
 *
 * `country` is the request's Store country (§5.7.3). A provider whose Prices depend on it is asked for
 * its own country, and its entries are cached under that country's key (`countryKey`).
 */
export async function lookUpPreviews(
  urls: readonly string[],
  services: PreviewServices,
  country?: string,
): Promise<Record<string, PreviewResult>> {
  const results = new Map<string, Promise<PreviewResult>>();
  const keyOf = new Map<string, string>(); // URL → key
  for (const url of urls) {
    if (results.has(url) || keyOf.has(url)) continue;
    const key = normalizeUrl(url);
    if (key === undefined) {
      results.set(url, Promise.resolve({ error: "Not an http or https URL" }));
    } else {
      keyOf.set(url, key);
    }
  }

  const entries = new Map<string, Promise<PreviewResult>>();
  // Keyed by provider, and by the key the provider fetches, not the cache key.
  const waiting = new Map<Provider, Map<string, Waiting>>();
  let misses = 0;
  for (const key of new Set(keyOf.values())) {
    const provider = services.providers.find((p) => p.handles(key));
    if (provider === undefined) {
      entries.set(
        key,
        Promise.resolve({ error: "No preview provider handles this URL yet" }),
      );
      continue;
    }
    const cacheKey = cacheKeyOf(key, provider, country);
    // A miss here may already be in flight for another request; it still counts, which is simpler
    // and errs on the side of less work.
    if (services.cache.get(cacheKey) === undefined) {
      if (misses >= MAX_MISSES_PER_REQUEST) {
        entries.set(
          key,
          Promise.resolve({ error: TOO_MANY_MISSES, retryLater: true }),
        );
        continue;
      }
      misses++;
    }
    // `getOrFetch` calls `load` at once, and only for a key that is neither cached nor in flight, so
    // `waiting` ends up holding exactly the keys this request must fetch.
    const entry = services.cache.getOrFetch(cacheKey, () => {
      const { promise, resolve, reject } =
        Promise.withResolvers<FetchedPreview>();
      let forProvider = waiting.get(provider);
      if (forProvider === undefined) {
        forProvider = new Map();
        waiting.set(provider, forProvider);
      }
      forProvider.set(key, { resolve, reject });
      return promise;
    });
    entries.set(key, entry.then(toResult));
  }

  for (const [provider, keys] of waiting) {
    for (const batch of chunks([...keys], provider.maxBatch)) {
      void runBatch(
        provider,
        new Map(batch),
        services.queues,
        provider.countryFor?.(country),
      );
    }
  }

  for (const [url, key] of keyOf) {
    const entry = entries.get(key);
    if (entry !== undefined) results.set(url, entry);
  }
  const settled = await Promise.all(
    [...results].map(async ([url, result]) => [url, await result] as const),
  );
  // `fromEntries` defines own properties, so a URL such as "__proto__" can't touch the prototype.
  return Object.fromEntries(settled);
}

function toResult(entry: CacheEntry<FetchedPreview>): PreviewResult {
  if (entry.ok) return entry.preview;
  return entry.uncached === true
    ? { error: entry.error, retryLater: true }
    : { error: entry.error };
}

/** The key `provider`'s entry for `key` is cached under, for the request's Store country. */
export function cacheKeyOf(
  key: string,
  provider: Provider,
  country: string | undefined,
): string {
  return provider.countryFor === undefined
    ? key
    : countryKey(key, provider.countryFor(country));
}

/**
 * The cache key of a provider's entry for one Store country, such as `country:RO|steam:app:620`. Only
 * the keys of a provider with `countryFor` get one. The country comes first: no normalized key (§5.2)
 * starts with `country:`, and a generic key may hold a `|`, so a country key can never equal another
 * URL's key, and two never share one.
 */
export function countryKey(key: string, country: string): string {
  return `country:${country}|${key}`;
}

/** Fetches one batch on the provider's queue, unless it queues its own requests, and settles each key's wait. Never rejects. */
async function runBatch(
  provider: Provider,
  batch: ReadonlyMap<string, Waiting>,
  queues: ProviderQueues,
  country: string | undefined,
): Promise<void> {
  try {
    const fetch = () => provider.fetchMany([...batch.keys()], country);
    const fetched = await (provider.queuesRequests === true
      ? fetch()
      : queues.for(provider.name).run(fetch));
    for (const [key, w] of batch) {
      const result = fetched.get(key);
      if (result === undefined) {
        w.reject(new Error("The provider gave no preview"));
      } else if (result instanceof Error) {
        w.reject(result);
      } else {
        w.resolve(result);
      }
    }
  } catch (error) {
    const failure =
      error instanceof QueueFullError
        ? new UncachedError(PROVIDER_BUSY)
        : error instanceof Error
          ? error
          : new Error(String(error));
    for (const w of batch.values()) w.reject(failure);
  }
}

/** `items` in runs of at most `size` (at least 1). */
export function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  const step = Math.max(1, size);
  for (let i = 0; i < items.length; i += step) {
    result.push(items.slice(i, i + step));
  }
  return result;
}
