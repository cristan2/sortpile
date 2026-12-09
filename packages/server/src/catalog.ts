// `POST /api/catalog/match` (SPEC §5.5.4, §12.2): the exact TMDB catalog entry for a film's title and
// year, or for an IMDb id, from the metadata cache or from TMDB.
import {
  comparableTitle,
  IMDB_ID,
  isImdbQuery,
  MAX_CATALOG_QUERIES,
  MAX_CATALOG_TITLE_LENGTH,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  tmdbMovieUrl,
  type CatalogEntry,
  type CatalogMatch,
  type CatalogMatchError,
  type CatalogMatchRequest,
  type CatalogQuery,
} from "@sortpile/core";
import { UncachedError, type CacheEntry, type MetadataCache } from "./cache.ts";
import { PROVIDER_BUSY } from "./previews.ts";
import { NOT_FOUND, type TmdbClient } from "./providers/tmdb/client.ts";
import { QueueFullError, type ProviderQueues } from "./queue.ts";

/**
 * Most queries one request may send to TMDB. The rest of its misses answer `retryLater`, so one
 * request can't hold a response open for long. At TMDB's 20 requests a second (§12.4), 100 misses
 * take about 5 s.
 */
export const MAX_MATCH_MISSES_PER_REQUEST = 100;

/** The answer for a miss over `MAX_MATCH_MISSES_PER_REQUEST`. */
export const TOO_MANY_MATCH_MISSES =
  "Not looked up: too many new films in one request. Ask again later";

/** What the cache holds for a match key: the catalog entry, or `null` for no match. */
export type CachedMatch = CatalogEntry | null;

export interface CatalogServices {
  /** The metadata cache, typed for match answers. Its keys never equal a §5.2 key. */
  readonly matchCache: MetadataCache<CachedMatch>;
  readonly queues: ProviderQueues;
  readonly tmdb: TmdbClient;
}

/** The request body, or why it is refused. */
export function parseCatalogMatchRequest(
  body: unknown,
): CatalogMatchRequest | CatalogMatchError {
  const queries: unknown =
    typeof body === "object" && body !== null
      ? (body as { queries?: unknown }).queries
      : undefined;
  if (!Array.isArray(queries)) {
    return {
      error: "The body must be { queries: ({ title, year } | { imdbId })[] }",
    };
  }
  if (queries.length > MAX_CATALOG_QUERIES) {
    return { error: `At most ${MAX_CATALOG_QUERIES} queries per request` };
  }
  const parsed: CatalogQuery[] = [];
  for (const query of queries) {
    const one = parseQuery(query);
    if (one === undefined) {
      return {
        error: `Every query must be { title, year } with a title of 1 to ${MAX_CATALOG_TITLE_LENGTH} characters and a whole year from ${MIN_CATALOG_YEAR} to ${MAX_CATALOG_YEAR}, or { imdbId } with an IMDb id such as tt0816692`,
      };
    }
    parsed.push(one);
  }
  return { queries: parsed };
}

/** One query, or undefined when it is malformed. A title is trimmed: Source rows may pad it. */
function parseQuery(query: unknown): CatalogQuery | undefined {
  if (typeof query !== "object" || query === null) return undefined;
  const { title, year, imdbId } = query as Record<string, unknown>;
  if (imdbId !== undefined) {
    return title === undefined &&
      year === undefined &&
      typeof imdbId === "string" &&
      IMDB_ID.test(imdbId)
      ? { imdbId }
      : undefined;
  }
  if (typeof title !== "string") return undefined;
  const trimmed = title.trim();
  if (
    trimmed === "" ||
    trimmed.length > MAX_CATALOG_TITLE_LENGTH ||
    typeof year !== "number" ||
    !Number.isInteger(year) ||
    year < MIN_CATALOG_YEAR ||
    year > MAX_CATALOG_YEAR
  ) {
    return undefined;
  }
  return { title: trimmed, year };
}

/**
 * The metadata cache key of a query. `match:` is no §5.2 prefix, so these keys never equal a
 * preview's. They hold only a public film title or id, never whose list it came from (ADR 0002).
 */
export function matchKey(query: CatalogQuery): string {
  return isImdbQuery(query)
    ? `match:tmdb:imdb:${query.imdbId.toLowerCase()}`
    : `match:tmdb:title:${comparableTitle(query.title)}:${query.year}`;
}

/**
 * The match for every query, in request order.
 *
 * Each distinct key is answered from the cache or looked up once, even when several queries or several
 * concurrent requests share it. Each lookup is one task on the `tmdb` queue. Answers are cached, "no
 * match" included. As in previews (F2), a miss over `MAX_MATCH_MISSES_PER_REQUEST`, a miss refused by a
 * full queue, a failure about this server (no token, a refused token) and a passing failure of TMDB are
 * not cached, and answer `retryLater`.
 */
export async function matchCatalog(
  queries: readonly CatalogQuery[],
  services: CatalogServices,
): Promise<CatalogMatch[]> {
  const byKey = new Map<string, Promise<CatalogMatch>>();
  let misses = 0;
  for (const query of queries) {
    const key = matchKey(query);
    if (byKey.has(key)) continue;
    // A miss here may already be in flight for another request; it still counts, as in previews.
    if (services.matchCache.get(key) === undefined) {
      if (misses >= MAX_MATCH_MISSES_PER_REQUEST) {
        byKey.set(
          key,
          Promise.resolve({ error: TOO_MANY_MATCH_MISSES, retryLater: true }),
        );
        continue;
      }
      misses++;
    }
    const entry = services.matchCache.getOrFetch(key, () =>
      lookUp(query, services),
    );
    byKey.set(key, entry.then(toMatch));
  }
  return Promise.all(
    queries.map((query) => byKey.get(matchKey(query)) as Promise<CatalogMatch>),
  );
}

function toMatch(entry: CacheEntry<CachedMatch>): CatalogMatch {
  if (entry.ok) return entry.preview;
  return entry.uncached === true
    ? { error: entry.error, retryLater: true }
    : { error: entry.error };
}

/** One lookup, as a task on the `tmdb` queue. */
async function lookUp(
  query: CatalogQuery,
  services: CatalogServices,
): Promise<CachedMatch> {
  try {
    return await services.queues
      .for("tmdb")
      .run(() =>
        isImdbQuery(query)
          ? findByImdbId(query.imdbId.toLowerCase(), services.tmdb)
          : searchByTitle(query.title, query.year, services.tmdb),
      );
  } catch (error) {
    if (error instanceof QueueFullError) throw new UncachedError(PROVIDER_BUSY);
    throw error;
  }
}

/** A film as `/search/movie` and `/find` list it. Everything may be missing. */
interface ListedFilm {
  readonly id?: unknown;
  readonly title?: unknown;
}

/**
 * `/search/movie` with the title as given and the year, as F1 measured it (TMDB's default language is
 * English), accepted only when exactly one result's title equals the
 * query's as §5.5.4 compares them. `original_title`, popularity and the release year aren't used.
 */
async function searchByTitle(
  title: string,
  year: number,
  tmdb: TmdbClient,
): Promise<CachedMatch> {
  const body = await tmdb.get("search/movie", {
    query: title,
    year: String(year),
    include_adult: "false",
  });
  if (body === NOT_FOUND) return null;
  const results = filmsIn(body, "results");
  const wanted = comparableTitle(title);
  const same = results.filter(
    (film) =>
      typeof film.title === "string" && comparableTitle(film.title) === wanted,
  );
  return same.length === 1 ? entryOf(same[0]) : null;
}

/** `/find` by IMDb id, accepted only when exactly one film comes back. A TV series isn't a film. */
async function findByImdbId(
  imdbId: string,
  tmdb: TmdbClient,
): Promise<CachedMatch> {
  const body = await tmdb.get(`find/${imdbId}`, {
    external_source: "imdb_id",
  });
  if (body === NOT_FOUND) return null;
  const films = filmsIn(body, "movie_results");
  return films.length === 1 ? entryOf(films[0]) : null;
}

function filmsIn(body: object, field: string): readonly ListedFilm[] {
  const list: unknown = (body as Record<string, unknown>)[field];
  if (!Array.isArray(list)) {
    throw new UncachedError("TMDB gave no list of films. Ask again later");
  }
  return list.filter(
    (film): film is ListedFilm => typeof film === "object" && film !== null,
  );
}

function entryOf(film: ListedFilm | undefined): CachedMatch {
  const id = film?.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
    throw new UncachedError("TMDB gave a film without an id. Ask again later");
  }
  return { catalog: "tmdb", id: String(id), url: tmdbMovieUrl(id) };
}
