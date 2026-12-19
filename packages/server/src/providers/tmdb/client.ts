// The TMDB client: one authenticated GET to TMDB's v3 API, shared by the TMDB provider (F2) and the
// catalog match endpoint (F3). It reads `TMDB_TOKEN` on every call and never puts it in a message.
import { UncachedError } from "../../cache.ts";
import { hasKey, requireKey, type Env } from "../../env.ts";
import { recordingFetch } from "../../inspect/recorder.ts";

/** How long one call to TMDB may take. */
export const TMDB_TIMEOUT_MS = 10_000;
/** TMDB's v3 API; a path such as `movie/603` follows. */
export const TMDB_API_URL = "https://api.themoviedb.org/3/";

/** The answer when TMDB refuses the token. Not cached: it's about this server, not the film. */
export const TOKEN_REFUSED = "TMDB refused this server's TMDB_TOKEN";
/** The answer when the token isn't set. Not cached, so answers come once it is. */
export const NO_TOKEN = "This server has no TMDB_TOKEN";

/** The environment variable that holds the TMDB read access token (never its value). */
const KEY_NAME = "TMDB_TOKEN";
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

/** What `get` gives when TMDB answers 404: it doesn't know what was asked for. */
export const NOT_FOUND = Symbol("TMDB not found");

export interface TmdbClientOptions {
  /** Where `TMDB_TOKEN` is read from, on every request. */
  readonly env?: Env;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
}

export interface TmdbClient {
  /**
   * TMDB's JSON object for `path` with `params`, or `NOT_FOUND`. Every other failure is an
   * `UncachedError`: no token, a refused token, or a passing problem. No message carries the token.
   */
  get(
    path: string,
    params: Readonly<Record<string, string>>,
  ): Promise<object | typeof NOT_FOUND>;
}

export function createTmdbClient(options: TmdbClientOptions = {}): TmdbClient {
  const env = options.env ?? process.env;
  // Recorded only while an inspection runs (§16.2).
  const fetchFn = recordingFetch(options.fetch ?? fetch);
  return {
    async get(path, params) {
      if (!hasKey(KEY_NAME, env)) throw new UncachedError(NO_TOKEN);
      const url = new URL(path, TMDB_API_URL);
      for (const [name, value] of Object.entries(params)) {
        url.searchParams.set(name, value);
      }
      let response: Response;
      try {
        response = await fetchFn(url, {
          headers: {
            authorization: `Bearer ${requireKey(KEY_NAME, env)}`,
            accept: "application/json",
          },
          signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
        });
      } catch {
        // The error itself isn't quoted: nothing about the request may reach a message.
        throw new UncachedError("TMDB didn't answer. Ask again later");
      }
      if (response.status === HTTP_NOT_FOUND) return NOT_FOUND;
      if (response.status === HTTP_UNAUTHORIZED) {
        throw new UncachedError(TOKEN_REFUSED);
      }
      if (!response.ok) {
        throw new UncachedError(
          `TMDB answered HTTP ${response.status}. Ask again later`,
        );
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new UncachedError("TMDB's answer wasn't JSON. Ask again later");
      }
      if (typeof body !== "object" || body === null) {
        throw new UncachedError("TMDB gave no answer. Ask again later");
      }
      return body;
    },
  };
}
