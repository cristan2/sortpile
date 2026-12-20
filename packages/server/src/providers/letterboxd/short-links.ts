// The film a `boxd.it` short link names (SPEC §5.5.4), read from the address it redirects to. The redirect
// is never followed and no Letterboxd page is ever fetched (ADR 0004).
import { LETTERBOXD_SLUG } from "@sortpile/core";
import { UncachedError } from "../../cache.ts";
import { recordingFetch } from "../../inspect/recorder.ts";
import { USER_AGENT } from "../../net/safe-fetch.ts";

/** How long a short link may take to answer *(default)*. */
export const SHORT_LINK_TIMEOUT_MS = 10_000;

const HTTP_NOT_FOUND = 404;

/** A film's page, or a member's diary entry or review of it: `[/<user>]/film/<slug>/…`. */
const FILM_PATH = /^\/(?:[^/]+\/)?film\/([^/]+)(?:\/|$)/;

export interface ShortLinks {
  /** The film's slug, or `null` when the link names no film. A passing failure is an `UncachedError`. */
  slugOf(code: string): Promise<string | null>;
}

export interface ShortLinksOptions {
  /** Replaceable in tests. */
  readonly fetch?: typeof fetch;
}

export function createShortLinks(options: ShortLinksOptions = {}): ShortLinks {
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  return {
    async slugOf(code) {
      let response: Response;
      try {
        response = await fetchFn(
          `https://boxd.it/${encodeURIComponent(code)}`,
          {
            headers: { "user-agent": USER_AGENT },
            redirect: "manual",
            signal: AbortSignal.timeout(SHORT_LINK_TIMEOUT_MS),
          },
        );
      } catch {
        throw new UncachedError("boxd.it didn't answer. Ask again later");
      }
      // Only the address matters: the body is left unread.
      await response.body?.cancel().catch(() => undefined);
      if (response.status === HTTP_NOT_FOUND) return null;
      const location = response.headers.get("location");
      if (location === null)
        throw new UncachedError(
          `boxd.it answered HTTP ${response.status}. Ask again later`,
        );
      return slugIn(location);
    },
  };
}

/** The slug in a Letterboxd film address, or `null` for any other address. */
function slugIn(location: string): string | null {
  let url: URL;
  try {
    url = new URL(location);
  } catch {
    return null;
  }
  if (url.hostname.replace(/^www\./, "") !== "letterboxd.com") return null;
  const slug = FILM_PATH.exec(url.pathname)?.[1]?.toLowerCase();
  return slug !== undefined && LETTERBOXD_SLUG.test(slug) ? slug : null;
}
