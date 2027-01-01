// The TMDB provider: film previews and Provider tags from `GET /3/movie/{id}` (SPEC §5.3, §12.4, §12.6).
import {
  isRuntime,
  SITE_NAMES,
  TMDB_FILM_KEY_PREFIX,
  type FetchedPreview,
} from "@sortpile/core";
import { UncachedError } from "../../cache.ts";
import type { Env } from "../../env.ts";
import type { Provider } from "../provider.ts";
import { createTmdbClient, NOT_FOUND } from "./client.ts";

export { NO_TOKEN, TMDB_TIMEOUT_MS, TOKEN_REFUSED } from "./client.ts";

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
/**
 * Keys in one task. TMDB has no batch endpoint, so each film is its own request and its own task on
 * the `tmdb` queue, which keeps the queue's limits (§12.4) per request.
 */
export const TMDB_BATCH_SIZE = 1;

/** `vote_average` is out of 10; a Preview's rating is out of 100. */
const RATING_SCALE = 10;

const TMDB_KEY = /^tmdb:movie:(\d+)$/;

/** The answer for an id TMDB doesn't know. It is cached, like any fact about the film. */
export const NO_SUCH_FILM = "TMDB has no film with this id";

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
  /** In minutes, or 0 when TMDB has none. */
  readonly runtime?: number | null;
  readonly overview?: string | null;
  readonly genres?: readonly { readonly name?: string | null }[] | null;
}

export function createTmdbProvider(
  options: TmdbProviderOptions = {},
): Provider {
  const client = createTmdbClient({
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const now = options.now ?? Date.now;

  /**
   * The film's details. A failure about the film is a plain `Error`, which is cached; one about this
   * server or a passing problem is an `UncachedError`. No message carries the token.
   */
  async function fetchMovie(id: string): Promise<Movie> {
    const body = await client.get(`movie/${id}`, { language: TMDB_LANGUAGE });
    if (body === NOT_FOUND) throw new Error(NO_SUCH_FILM);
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
              TMDB_FILM_KEY_PREFIX + id,
              movie.title
                ? previewOf(movie, movie.title, now())
                : new UncachedError("TMDB gave no title. Ask again later"),
            );
          } catch (error) {
            results.set(
              TMDB_FILM_KEY_PREFIX + id,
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
    site: SITE_NAMES.tmdb,
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(rated
      ? { rating: Math.round((movie.vote_average ?? 0) * RATING_SCALE) }
      : {}),
    ...(releaseDate === undefined ? {} : { releaseDate }),
    // 0 tells "TMDB has none" from a preview fetched before the runtime was kept (§12.3).
    runtime: isRuntime(movie.runtime) ? movie.runtime : 0,
    ...(description === undefined ? {} : { description }),
    fetchedAt,
    providerTags,
  };
}
