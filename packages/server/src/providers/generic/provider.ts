// The generic provider: any page's Open Graph tags and title, fetched safely (SPEC §5.3, §12.5).
import {
  isGenericKey,
  isGogSlugKey,
  siteOfHost,
  skuOfPage,
  urlOfGogSlugKey,
  urlOfGenericKey,
  type FetchedPreview,
} from "@sortpile/core";
import { isIP } from "node:net";
import {
  FetchError,
  safeFetch,
  type FetchedPage,
  type SafeFetchOptions,
} from "../../net/safe-fetch.ts";
import { currentRecorder } from "../../inspect/recorder.ts";
import type { Provider } from "../provider.ts";
import {
  BLOCKED_MESSAGE,
  BLOCKING_STATUSES,
  previewOf,
  readPage,
} from "./page.ts";

/** The media types read as HTML. */
const HTML_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
]);
/** The error for a GOG game whose page redirects elsewhere than a game page: it has none any more. */
export const NO_GOG_PAGE_MESSAGE =
  "GOG has no store page for this game any more.";

/** A GOG game page's path, `/game/<slug>` with any language segment. */
const GOG_GAME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?game\/[^/]+\/?$/i;

/** Whether a page that answered is a GOG game page, after any redirect. */
function isGogGamePage(url: URL): boolean {
  return (
    /(^|\.)gog\.com$/i.test(url.hostname) && GOG_GAME_PATH.test(url.pathname)
  );
}

/**
 * Whether a page is Goodreads', which refuses the server with a bot check (docs/measurements/K1.md §9), so
 * none is ever fetched, not even when another site redirects to it (ADR 0004). A book's page has a key of
 * its own, which no provider handles.
 */
function isGoodreads(url: URL): boolean {
  return `.${siteOfHost(url.hostname)}`.endsWith(".goodreads.com");
}

/** Used when the page names no charset, or one the runtime doesn't know. */
const DEFAULT_CHARSET = "utf-8";

export interface GenericProviderOptions {
  /** Replaceable in tests, which use a local server and a fake resolver. */
  readonly fetch?: Omit<SafeFetchOptions, "accept" | "refusal">;
  /** Replaceable in tests, to stand in for https or for a filtered port. */
  readonly fetchPage?: (
    url: string,
    options: SafeFetchOptions,
  ) => Promise<FetchedPage>;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

/**
 * The URLs tried for a generic key, in order. The first, at https, is the canonical one. The others
 * stand for the same key too: the key keeps neither the scheme nor `www.`, so a site served only at
 * http, or only at `www.`, is still found.
 */
export function urlsToTry(key: string): string[] {
  // A GOG game page has one address; there is no http or bare-host variant to fall back to.
  const gogPage = urlOfGogSlugKey(key);
  if (gogPage !== undefined) return [gogPage];
  const canonical = urlOfGenericKey(key);
  if (canonical === undefined) return [];
  const https = new URL(canonical);
  const hosts = [https.hostname];
  if (isIP(https.hostname) === 0 && !https.hostname.startsWith("[")) {
    hosts.push(`www.${https.hostname}`);
  }
  return hosts.flatMap((host) =>
    ["https:", "http:"].map((protocol) => {
      const url = new URL(canonical);
      url.protocol = protocol;
      url.hostname = host;
      return url.href;
    }),
  );
}

export function createGenericProvider(
  options: GenericProviderOptions = {},
): Provider {
  const now = options.now ?? Date.now;
  const fetchPage = options.fetchPage ?? safeFetch;
  const fetchOptions: SafeFetchOptions = {
    ...options.fetch,
    refusal: (url) => (isGoodreads(url) ? BLOCKED_MESSAGE : undefined),
    accept: (mediaType) => HTML_TYPES.has(mediaType),
  };

  /**
   * Tries each of `urlsToTry(key)` while the failure says the page might be at another of them: the
   * host didn't resolve (then its other scheme is skipped) or nothing answered. Any other failure, a
   * timeout included, stops there. On failure it throws the canonical attempt's error, so what gets
   * cached for the key never depends on a fallback.
   */
  async function fetchOne(key: string): Promise<FetchedPreview> {
    let canonicalError: unknown;
    let skipHost: string | undefined;
    for (const url of urlsToTry(key)) {
      const { hostname } = new URL(url);
      if (hostname === skipHost) continue;
      let page: FetchedPage;
      try {
        page = await fetchPage(url, fetchOptions);
      } catch (error) {
        canonicalError ??=
          error instanceof FetchError &&
          error.status !== undefined &&
          BLOCKING_STATUSES.has(error.status)
            ? new Error(BLOCKED_MESSAGE)
            : error;
        if (!(error instanceof FetchError)) break;
        if (error.failure === "host") skipHost = hostname;
        else if (error.failure !== "connection") break;
        continue;
      }
      // While an inspection runs, the page's metadata is recorded, whatever becomes of the page (§16.2.3).
      currentRecorder()?.page(
        page.url.href,
        page.status,
        decode(page.body, page.contentType),
      );
      // A delisted GOG game's page redirects to the store's catalog (G1 §1): no preview of its own, so the
      // Item keeps its Source row's fallback (§6) rather than taking the catalog's.
      if (isGogSlugKey(key) && !isGogGamePage(page.url))
        throw new Error(NO_GOG_PAGE_MESSAGE);
      try {
        const html = decode(page.body, page.contentType);
        const facts = readPage(html);
        const preview = previewOf(facts, page.url, now());
        // A GOG game page's product id, which the GOG provider asks its Prices by (§5.7.2).
        const gogProductId = isGogSlugKey(key) ? skuOfPage(facts) : undefined;
        return gogProductId === undefined
          ? preview
          : { ...preview, gogProductId };
      } catch (error) {
        throw canonicalError ?? error;
      }
    }
    throw canonicalError ?? new Error("Not a generic key");
  }

  return {
    name: "generic",
    // One page per queue task, so the queue's concurrency is the number of pages fetched at once.
    maxBatch: 1,
    // GOG game links too: the GOG provider, asked first, takes their pages from here and adds the Store
    // country's Price (§5.3). `gog:product:` keys stay out.
    handles: (key) => isGenericKey(key) || isGogSlugKey(key),
    async fetchMany(keys) {
      const results = new Map<string, FetchedPreview | Error>();
      for (const key of keys) {
        try {
          results.set(key, await fetchOne(key));
        } catch (error) {
          results.set(
            key,
            error instanceof Error ? error : new Error(String(error)),
          );
        }
      }
      return results;
    },
  };
}

/** The body as text, in the charset of the `Content-Type` header, or UTF-8. */
function decode(body: Buffer, contentType: string): string {
  const charset = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(contentType)?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset ?? DEFAULT_CHARSET);
  } catch {
    decoder = new TextDecoder(DEFAULT_CHARSET);
  }
  return decoder.decode(body);
}
