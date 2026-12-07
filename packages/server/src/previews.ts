// `POST /api/previews` (SPEC §12.2): every URL's Preview, from the cache or from its provider.
import {
  MAX_PREVIEW_URL_LENGTH,
  MAX_PREVIEW_URLS,
  normalizeUrl,
  type Preview,
  type PreviewResult,
} from "@sortpile/core";
import type { CacheEntry, MetadataCache } from "./cache.ts";
import type { Provider } from "./providers/provider.ts";
import type { ProviderQueues } from "./queue.ts";

export interface PreviewServices {
  readonly cache: MetadataCache<Preview>;
  readonly queues: ProviderQueues;
  /** Asked in order; the first that handles a key fetches it. */
  readonly providers: readonly Provider[];
}

/** The request body's URLs, or why the body is refused. */
export function parsePreviewsRequest(
  body: unknown,
): { readonly urls: readonly string[] } | { readonly error: string } {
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
  return { urls: urls as string[] };
}

/** A key to fetch, waiting for its batch. */
interface Waiting {
  readonly url: string;
  readonly resolve: (preview: Preview) => void;
  readonly reject: (error: Error) => void;
}

/**
 * The Preview, or why there is none, for every distinct URL in `urls`.
 *
 * URLs are normalized, and each key is answered from the cache or fetched once, even when several URLs
 * or several concurrent requests share it. Misses are grouped by provider, cut into the provider's
 * batches, and each batch runs as one task on the provider's queue. Results, failures included, are
 * cached. A key no provider handles gets an error and is not cached.
 */
export async function lookUpPreviews(
  urls: readonly string[],
  services: PreviewServices,
): Promise<Record<string, PreviewResult>> {
  const results = new Map<string, Promise<PreviewResult>>();
  const urlOf = new Map<string, string>(); // key → the first URL seen for it
  const keyOf = new Map<string, string>(); // URL → key
  for (const url of urls) {
    if (results.has(url) || keyOf.has(url)) continue;
    const key = normalizeUrl(url);
    if (key === undefined) {
      results.set(url, Promise.resolve({ error: "Not an http or https URL" }));
      continue;
    }
    keyOf.set(url, key);
    if (!urlOf.has(key)) urlOf.set(key, url);
  }

  const entries = new Map<string, Promise<CacheEntry<Preview>>>();
  const waiting = new Map<Provider, Map<string, Waiting>>();
  for (const [key, url] of urlOf) {
    const provider = services.providers.find((p) => p.handles(key));
    if (provider === undefined) {
      entries.set(
        key,
        Promise.resolve({
          ok: false,
          error: "No preview provider handles this URL yet",
        }),
      );
      continue;
    }
    // `getOrFetch` calls `load` at once, and only for a key that is neither cached nor in flight, so
    // `waiting` ends up holding exactly the keys this request must fetch.
    entries.set(
      key,
      services.cache.getOrFetch(key, () => {
        const { promise, resolve, reject } = Promise.withResolvers<Preview>();
        let forProvider = waiting.get(provider);
        if (forProvider === undefined) {
          forProvider = new Map();
          waiting.set(provider, forProvider);
        }
        forProvider.set(key, { url, resolve, reject });
        return promise;
      }),
    );
  }

  for (const [provider, keys] of waiting) {
    for (const batch of chunks([...keys], provider.maxBatch)) {
      void runBatch(provider, new Map(batch), services.queues);
    }
  }

  for (const [url, key] of keyOf) {
    const entry = entries.get(key);
    if (entry === undefined) continue; // Not reachable: every key has an entry.
    results.set(
      url,
      entry.then((e) => (e.ok ? e.preview : { error: e.error })),
    );
  }
  const settled = await Promise.all(
    [...results].map(async ([url, result]) => [url, await result] as const),
  );
  // `fromEntries` defines own properties, so a URL such as "__proto__" can't touch the prototype.
  return Object.fromEntries(settled);
}

/** Fetches one batch on the provider's queue and settles each key's wait. Never rejects. */
async function runBatch(
  provider: Provider,
  batch: ReadonlyMap<string, Waiting>,
  queues: ProviderQueues,
): Promise<void> {
  const requests = new Map([...batch].map(([key, w]) => [key, w.url]));
  try {
    const fetched = await queues
      .for(provider.name)
      .run(() => provider.fetchMany(requests));
    for (const [key, w] of batch) {
      const result = fetched.get(key);
      if (result === undefined)
        w.reject(new Error("The provider gave no preview"));
      else if (result instanceof Error) w.reject(result);
      else w.resolve(result);
    }
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    for (const w of batch.values()) w.reject(failure);
  }
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  const step = Math.max(1, size);
  for (let i = 0; i < items.length; i += step) {
    result.push(items.slice(i, i + step));
  }
  return result;
}
