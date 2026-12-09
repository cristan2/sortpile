// The TMDB provider: film previews and Provider tags from `GET /3/movie/{id}` (SPEC §5.3, §12.4, §12.6).
import type { FetchedPreview } from "@sortpile/core";
import { UncachedError } from "../../cache.ts";
import { hasKey, requireKey, type Env } from "../../env.ts";
import type { Provider } from "../provider.ts";

/** The language of titles, overviews and genre names. */
export const TMDB_LANGUAGE = "en-US";
/** Where TMDB serves images: a size and the `poster_path` follow. */
export const TMDB_IMAGE_BASE_URL = "https://image.tmdb.org/t/p/";
/** The poster width asked for: one of TMDB's `poster_sizes`, enough for a Card's thumbnail. */
export const TMDB_POSTER_SIZE = "w342";
/**
 * Fewest votes for a rating *(default)*. Below it `vote_average` says little, so a film with three
 * votes shows none.
 */
export const TMDB_MIN_VOTE_COUNT = 50;
/** How long one call to TMDB may take. */
export const TMDB_TIMEOUT_MS = 10_000;
/**
 * Keys in one task. TMDB has no batch endpoint, so each film is its own request and its own task on
 * the `tmdb` queue, which keeps the queue's limits (§12.4) per request.
 */
export const TMDB_BATCH_SIZE = 1;

/** The environment variable that holds the TMDB read access token (never its value). */
const KEY_NAME = "TMDB_TOKEN";
const MOVIE_URL = "https://api.themoviedb.org/3/movie/";
/** `vote_average` is out of 10; a Preview's rating is out of 100. */
const RATING_SCALE = 10;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

const KEY_PREFIX = "tmdb:movie:";
const TMDB_KEY = /^tmdb:movie:(\d+)$/;

/** The answer for an id TMDB doesn't know. It is cached, like any fact about the film. */
export const NO_SUCH_FILM = "TMDB has no film with this id";
/** The answer when TMDB refuses the token. Not cached: it's about this server, not the film. */
export const TOKEN_REFUSED = "TMDB refused this server's TMDB_TOKEN";
/** The answer when the token isn't set. Not cached, so previews come once it is. */
export const NO_TOKEN = "This server has no TMDB_TOKEN";

export interface TmdbProviderOptions {
  /** Where `TMDB_TOKEN` is read from, on every request. */
  readonly env?: Env;
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

/** The parts of a movie details answer that are read. Everything may be missing or null. */
interface Movie {
  readonly title?: string | null;
  readonly poster_path?: string | null;
  readonly vote_average?: number | null;
  readonly vote_count?: number | null;
  /** `YYYY-MM-DD`, or "" when TMDB has none. */
  readonly release_date?: string | null;
  readonly overview?: string | null;
  readonly genres?: readonly { readonly name?: string | null }[] | null;
}

export function createTmdbProvider(
  options: TmdbProviderOptions = {},
): Provider {
  const env = options.env ?? process.env;
  const fetchFn = options.fetch ?? fetch;
  const now = options.now ?? Date.now;

  /**
   * The film's details. A failure about the film is a plain `Error`, which is cached; one about this
   * server or a passing problem is an `UncachedError`. No message carries the token.
   */
  async function fetchMovie(id: string): Promise<Movie> {
    if (!hasKey(KEY_NAME, env)) throw new UncachedError(NO_TOKEN);
    const url = new URL(MOVIE_URL + id);
    url.searchParams.set("language", TMDB_LANGUAGE);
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
    if (response.status === HTTP_NOT_FOUND) throw new Error(NO_SUCH_FILM);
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
      throw new UncachedError("TMDB gave no film. Ask again later");
    }
    return body as Movie;
  }

  return {
    name: "tmdb",
    maxBatch: TMDB_BATCH_SIZE,
    handles: (key) => TMDB_KEY.test(key),
    async fetchMany(keys) {
      const results = new Map<string, FetchedPreview | Error>();
      await Promise.all(
        keys.map(async (key) => {
          const id = TMDB_KEY.exec(key)?.[1];
          if (id === undefined) {
            results.set(key, new Error("Not a TMDB key"));
            return;
          }
          try {
            const movie = await fetchMovie(id);
            results.set(
              KEY_PREFIX + id,
              movie.title
                ? previewOf(movie, movie.title, now())
                : new UncachedError("TMDB gave no title. Ask again later"),
            );
          } catch (error) {
            results.set(
              KEY_PREFIX + id,
              error instanceof Error ? error : new Error(String(error)),
            );
          }
        }),
      );
      return results;
    },
  };
}

function previewOf(
  movie: Movie,
  title: string,
  fetchedAt: number,
): FetchedPreview {
  const imageUrl = movie.poster_path
    ? TMDB_IMAGE_BASE_URL + TMDB_POSTER_SIZE + movie.poster_path
    : undefined;
  const rated =
    (movie.vote_count ?? 0) >= TMDB_MIN_VOTE_COUNT &&
    typeof movie.vote_average === "number";
  const releaseDate = movie.release_date || undefined;
  const description = movie.overview || undefined;
  const providerTags = (movie.genres ?? []).flatMap((genre) =>
    genre.name ? [genre.name] : [],
  );
  return {
    title,
    site: "TMDB",
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(rated
      ? { rating: Math.round((movie.vote_average ?? 0) * RATING_SCALE) }
      : {}),
    ...(releaseDate === undefined ? {} : { releaseDate }),
    ...(description === undefined ? {} : { description }),
    fetchedAt,
    providerTags,
  };
}
