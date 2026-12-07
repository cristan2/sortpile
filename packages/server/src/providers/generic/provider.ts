// The generic provider: any page's Open Graph tags and title, fetched safely (SPEC §5.3, §12.5).
import { isGenericKey, type Preview } from "@sortpile/core";
import { safeFetch, type SafeFetchOptions } from "../../net/safe-fetch.ts";
import type { Provider } from "../provider.ts";
import { previewOf, readPage } from "./page.ts";

/** The media types read as HTML. */
const HTML_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
]);
/** Used when the page names no charset, or one the runtime doesn't know. */
const DEFAULT_CHARSET = "utf-8";

export interface GenericProviderOptions {
  /** Replaceable in tests, which use a local server and a fake resolver. */
  readonly fetch?: Omit<SafeFetchOptions, "accept">;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

export function createGenericProvider(
  options: GenericProviderOptions = {},
): Provider {
  const now = options.now ?? Date.now;
  const fetchOptions: SafeFetchOptions = {
    ...options.fetch,
    accept: (mediaType) => HTML_TYPES.has(mediaType),
  };

  async function fetchOne(url: string): Promise<Preview> {
    const page = await safeFetch(url, fetchOptions);
    const html = decode(page.body, page.contentType);
    return previewOf(readPage(html), page.url, now());
  }

  return {
    name: "generic",
    // One page per queue task, so the queue's concurrency is the number of pages fetched at once.
    maxBatch: 1,
    handles: isGenericKey,
    async fetchMany(requests) {
      const results = new Map<string, Preview | Error>();
      for (const [key, url] of requests) {
        try {
          results.set(key, await fetchOne(url));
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
