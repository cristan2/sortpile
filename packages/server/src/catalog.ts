// `POST /api/catalog/match` (SPEC §5.5.4, §12.2): the exact catalog entry, from the metadata cache or
// from the Catalog: TMDB's for a film's title and year or for an IMDb id, or for a Letterboxd link by way of
// Wikidata, IGDB's for a Steam appid or a GOG product id, Open Library's for a book's ISBN, Goodreads book id
// or edition.
import {
  BOXD_CODE,
  comparableTitle,
  entryOfCatalogQuery,
  GOODREADS_BOOK_ID,
  igdbGameUrl,
  IMDB_ID,
  isBoxdCodeQuery,
  isImdbQuery,
  isLetterboxdSlugQuery,
  isSteamAppQuery,
  isGogProductQuery,
  isGoodreadsQuery,
  isIsbnQuery,
  isOpenLibraryQuery,
  isbn13Of,
  GOG_PRODUCT_ID,
  LETTERBOXD_SLUG,
  MAX_CATALOG_QUERIES,
  MAX_CATALOG_TITLE_LENGTH,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  OPEN_LIBRARY_EDITION_ID,
  OPEN_LIBRARY_WORK_ID,
  OPEN_LIBRARY_WORK_KEY_PREFIX,
  openLibraryEntry,
  STEAM_APP_ID,
  tmdbMovieUrl,
  type CatalogEntry,
  type CatalogMatch,
  type CatalogMatchError,
  type CatalogMatchRequest,
  type CatalogQuery,
  type FetchedPreview,
  type ImdbQuery,
  type TitleYearQuery,
} from "@sortpile/core";
import { UncachedError, type CacheEntry, type MetadataCache } from "./cache.ts";
import { chunks, PROVIDER_BUSY } from "./previews.ts";
import {
  apicalypseString,
  IGDB_MAX_ROWS,
  type IgdbClient,
} from "./providers/igdb/client.ts";
import { NOT_FOUND, type TmdbClient } from "./providers/tmdb/client.ts";
import type { BookLookup, Books } from "./providers/openlibrary/books.ts";
import type { ShortLinks } from "./providers/letterboxd/short-links.ts";
import {
  WIKIDATA_MAX_SLUGS,
  type WikidataClient,
} from "./providers/wikidata/client.ts";
import { QueueFullError, type ProviderQueues } from "./queue.ts";

/**
 * Most misses one request may look up. The rest answer `retryLater`, so one request can't hold a
 * response open for long. At TMDB's 20 requests a second (§12.4), 100 films take about 5 s; IGDB looks
 * up to `IGDB_MAX_ROWS` games up in one query.
 */
export const MAX_MATCH_MISSES_PER_REQUEST = 100;

/** The answer for a miss over `MAX_MATCH_MISSES_PER_REQUEST`. */
export const TOO_MANY_MATCH_MISSES =
  "Not looked up: too many new queries in one request. Ask again later";

/**
 * IGDB's `external_game_source` of each store whose ids give an exact match (§5.5.4, G1 §5): `category`,
 * which these numbers used to be, now matches nothing. A GOG `uid` is the product id, not the slug.
 */
export const EXTERNAL_GAME_SOURCES = { steam: 1, gog: 5 } as const;

type ExternalGameSource = keyof typeof EXTERNAL_GAME_SOURCES;

/** What the cache holds for a match key: the catalog entry, or `null` for no match. */
export type CachedMatch = CatalogEntry | null;

export interface CatalogServices {
  /** The metadata cache, typed for match answers. Its keys never equal a §5.2 key. */
  readonly matchCache: MetadataCache<CachedMatch>;
  /** The previews' cache, which takes the preview that comes with a book's match. */
  readonly cache: MetadataCache<FetchedPreview>;
  readonly queues: ProviderQueues;
  readonly tmdb: TmdbClient;
  readonly wikidata: WikidataClient;
  readonly shortLinks: ShortLinks;
  readonly igdb: IgdbClient;
  readonly books: BookLookup;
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
      error:
        "The body must be { queries: ({ title, year } | { imdbId } | { letterboxdSlug } | { boxdCode } | { steamAppId } | { gogProductId } | { isbn, goodreadsId? } | { goodreadsId } | { openLibraryId })[] }",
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
        error: `Every query must be { title, year } with a title of 1 to ${MAX_CATALOG_TITLE_LENGTH} characters and a whole year from ${MIN_CATALOG_YEAR} to ${MAX_CATALOG_YEAR}, { imdbId } with an IMDb id such as tt0816692, { letterboxdSlug } with a Letterboxd film slug such as "heat-1995", { boxdCode } with a boxd.it code such as "2bg8", { steamAppId } with a Steam appid such as "620", { gogProductId } with a GOG product id such as "1207658924", { isbn } with a valid ISBN-10 or ISBN-13, { goodreadsId } with a Goodreads book id such as "104", or both, or { openLibraryId } with a work's or an edition's id such as "OL893414W"`,
      };
    }
    parsed.push(one);
  }
  return { queries: parsed };
}

/** One query, or undefined when it is malformed. A title is trimmed: Source rows may pad it. */
function parseQuery(query: unknown): CatalogQuery | undefined {
  if (typeof query !== "object" || query === null) return undefined;
  const { title, year, imdbId, steamAppId, gogProductId } = query as Record<
    string,
    unknown
  >;
  if ("isbn" in query || "goodreadsId" in query || "openLibraryId" in query)
    return parseBookQuery(query);
  if ("letterboxdSlug" in query || "boxdCode" in query) {
    if (Object.keys(query).length !== 1) return undefined;
    const { letterboxdSlug, boxdCode } = query as Record<string, unknown>;
    if (typeof letterboxdSlug === "string")
      return LETTERBOXD_SLUG.test(letterboxdSlug)
        ? { letterboxdSlug }
        : undefined;
    return typeof boxdCode === "string" && BOXD_CODE.test(boxdCode)
      ? { boxdCode }
      : undefined;
  }
  if (gogProductId !== undefined) {
    return title === undefined &&
      year === undefined &&
      imdbId === undefined &&
      steamAppId === undefined &&
      typeof gogProductId === "string" &&
      GOG_PRODUCT_ID.test(gogProductId)
      ? { gogProductId }
      : undefined;
  }
  if (steamAppId !== undefined) {
    return title === undefined &&
      year === undefined &&
      imdbId === undefined &&
      typeof steamAppId === "string" &&
      STEAM_APP_ID.test(steamAppId)
      ? { steamAppId }
      : undefined;
  }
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

/** A book's query, its ISBN as an ISBN-13, or undefined when it is malformed. */
function parseBookQuery(query: object): CatalogQuery | undefined {
  const { isbn, goodreadsId, openLibraryId, ...others } = query as Record<
    string,
    unknown
  >;
  if (Object.keys(others).length > 0) return undefined;
  if (openLibraryId !== undefined)
    return isbn === undefined &&
      goodreadsId === undefined &&
      typeof openLibraryId === "string" &&
      (OPEN_LIBRARY_WORK_ID.test(openLibraryId) ||
        OPEN_LIBRARY_EDITION_ID.test(openLibraryId))
      ? { openLibraryId }
      : undefined;
  const id =
    typeof goodreadsId === "string" && GOODREADS_BOOK_ID.test(goodreadsId)
      ? goodreadsId
      : undefined;
  if (goodreadsId !== undefined && id === undefined) return undefined;
  if (isbn === undefined)
    return id === undefined ? undefined : { goodreadsId: id };
  const isbn13 = typeof isbn === "string" ? isbn13Of(isbn) : undefined;
  if (isbn13 === undefined) return undefined;
  return { isbn: isbn13, ...(id === undefined ? {} : { goodreadsId: id }) };
}

/**
 * The metadata cache key of a query. `match:` is no §5.2 prefix, so these keys never equal a
 * preview's. They hold only a public title or id, never whose list it came from (ADR 0002). An ISBN's
 * leaves out a Goodreads id beside it, which is a query of its own (`matchCatalog`).
 */
export function matchKey(query: CatalogQuery): string {
  if (isSteamAppQuery(query)) return `match:igdb:steam:${query.steamAppId}`;
  if (isGogProductQuery(query)) return `match:igdb:gog:${query.gogProductId}`;
  if (isIsbnQuery(query)) return `match:openlibrary:isbn:${query.isbn}`;
  if (isGoodreadsQuery(query))
    return `match:openlibrary:goodreads:${query.goodreadsId}`;
  if (isOpenLibraryQuery(query))
    return `match:openlibrary:id:${query.openLibraryId}`;
  if (isLetterboxdSlugQuery(query))
    return `match:tmdb:letterboxd:${query.letterboxdSlug}`;
  if (isBoxdCodeQuery(query)) return `match:tmdb:boxd:${query.boxdCode}`;
  return isImdbQuery(query)
    ? `match:tmdb:imdb:${query.imdbId.toLowerCase()}`
    : `match:tmdb:title:${comparableTitle(query.title)}:${query.year}`;
}

/** How to settle the match of a query waiting for its batch. */
interface PendingMatch {
  readonly resolve: (match: CachedMatch) => void;
  readonly reject: (error: Error) => void;
}

/**
 * The match for every query, in request order. A book whose ISBN gives no match, and only then, is looked up
 * by its Goodreads book id (§5.5.4), as a query of its own with its own cache entry.
 */
export async function matchCatalog(
  queries: readonly CatalogQuery[],
  services: CatalogServices,
): Promise<CatalogMatch[]> {
  const matches = await matchEach(queries, services);
  const again = queries.flatMap((query, index) =>
    matches[index] === null &&
    isIsbnQuery(query) &&
    query.goodreadsId !== undefined
      ? [{ index, query: { goodreadsId: query.goodreadsId } }]
      : [],
  );
  if (again.length === 0) return matches;
  const byGoodreadsId = await matchEach(
    again.map(({ query }) => query),
    services,
  );
  again.forEach(({ index }, i) => {
    matches[index] = byGoodreadsId[i] as CatalogMatch;
  });
  return matches;
}

/**
 * The match for every query, in request order, a Goodreads id beside an ISBN ignored.
 *
 * Each distinct key is answered from the cache or looked up once, even when several queries or several
 * concurrent requests share it. Each TMDB lookup is one task on the `tmdb` queue; IGDB's misses are
 * looked up together, up to `IGDB_MAX_ROWS` store ids in one task on the `igdb` queue, and Letterboxd's, up
 * to `WIKIDATA_MAX_SLUGS` slugs in one task on the `wikidata` queue. Books are looked up together too, by
 * `BookLookup`, which queues its own requests. Answers are
 * cached, "no match" included. As in previews (F2), a miss over `MAX_MATCH_MISSES_PER_REQUEST`, a miss refused by a
 * full queue, a failure about this server (no token, a refused token) and a passing failure of TMDB are
 * not cached, and answer `retryLater`.
 */
async function matchEach(
  queries: readonly CatalogQuery[],
  services: CatalogServices,
): Promise<CatalogMatch[]> {
  const byKey = new Map<string, Promise<CatalogMatch>>();
  const igdbWaiting = new Map<ExternalGameSource, Map<string, PendingMatch>>();
  const slugsWaiting = new Map<string, PendingMatch>();
  const codesWaiting = new Map<string, PendingMatch>();
  const isbnsWaiting = new Map<string, PendingMatch>();
  const goodreadsWaiting = new Map<string, PendingMatch>();
  let misses = 0;
  for (const query of queries) {
    const key = matchKey(query);
    if (byKey.has(key)) continue;
    const named = entryOfCatalogQuery(query);
    if (named !== undefined) {
      byKey.set(key, Promise.resolve(named));
      continue;
    }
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
    // `getOrFetch` calls `load` at once, and only for a key neither cached nor in flight, so
    // the waiting maps end up holding exactly the ids this request must look up.
    const entry = services.matchCache.getOrFetch(key, () => {
      if (isOpenLibraryQuery(query))
        return lookUpEdition(query.openLibraryId, services);
      const { promise, resolve, reject } = Promise.withResolvers<CachedMatch>();
      if (isLetterboxdSlugQuery(query)) {
        slugsWaiting.set(query.letterboxdSlug, { resolve, reject });
        return promise;
      }
      if (isBoxdCodeQuery(query)) {
        codesWaiting.set(query.boxdCode, { resolve, reject });
        return promise;
      }
      if (isIsbnQuery(query)) {
        isbnsWaiting.set(query.isbn, { resolve, reject });
        return promise;
      }
      if (isGoodreadsQuery(query)) {
        goodreadsWaiting.set(query.goodreadsId, { resolve, reject });
        return promise;
      }
      const store = storeIdOf(query);
      if (store === undefined)
        return lookUp(query as TitleYearQuery | ImdbQuery, services);
      let forSource = igdbWaiting.get(store.source);
      if (forSource === undefined) {
        forSource = new Map();
        igdbWaiting.set(store.source, forSource);
      }
      forSource.set(store.uid, { resolve, reject });
      return promise;
    });
    byKey.set(key, entry.then(toMatch));
  }
  for (const [source, waiting] of igdbWaiting) {
    for (const batch of chunks([...waiting], IGDB_MAX_ROWS)) {
      void lookUpExternalGames(source, new Map(batch), services);
    }
  }
  // Apart, so that slugs don't wait for the short links' redirects.
  void lookUpSlugs(
    [...slugsWaiting].map(([slug, pending]) => ({ slug, pending })),
    services,
  );
  void lookUpCodes(codesWaiting, services);
  if (isbnsWaiting.size > 0)
    void settleBooks(
      services.books.byIsbn([...isbnsWaiting.keys()]),
      isbnsWaiting,
      services,
    );
  if (goodreadsWaiting.size > 0)
    void settleBooks(
      services.books.byGoodreadsId([...goodreadsWaiting.keys()]),
      goodreadsWaiting,
      services,
    );
  return Promise.all(
    queries.map((query) => byKey.get(matchKey(query)) as Promise<CatalogMatch>),
  );
}

/** The store and its id that IGDB's `external_games` looks a query up by, or undefined for a TMDB query. */
function storeIdOf(
  query: CatalogQuery,
): { source: ExternalGameSource; uid: string } | undefined {
  if (isSteamAppQuery(query)) return { source: "steam", uid: query.steamAppId };
  if (isGogProductQuery(query))
    return { source: "gog", uid: query.gogProductId };
  return undefined;
}

function toMatch(entry: CacheEntry<CachedMatch>): CatalogMatch {
  if (entry.ok) return entry.preview;
  return entry.uncached === true
    ? { error: entry.error, retryLater: true }
    : { error: entry.error };
}

/**
 * One `external_games` query for a batch of one store's ids, as a task on the `igdb` queue, settling
 * each id's wait. An id is matched only when its rows name exactly one game; an id with none is `null`.
 * Never rejects.
 */
async function lookUpExternalGames(
  source: ExternalGameSource,
  batch: ReadonlyMap<string, PendingMatch>,
  services: CatalogServices,
): Promise<void> {
  let rows: readonly unknown[];
  try {
    rows = await services.queues
      .for("igdb")
      .run(() =>
        services.igdb.query(
          "external_games",
          `fields game.slug,uid; where external_game_source = ${EXTERNAL_GAME_SOURCES[source]} & uid = (${[...batch.keys()].map(apicalypseString).join(",")}); limit ${IGDB_MAX_ROWS};`,
        ),
      );
  } catch (error) {
    const failure = failureOf(error);
    for (const pending of batch.values()) pending.reject(failure);
    return;
  }
  const games = new Map<string, Map<string, CatalogEntry>>(); // uid → game id → entry
  for (const row of rows) {
    const { uid, game } = (
      typeof row === "object" && row !== null ? row : {}
    ) as { uid?: unknown; game?: { id?: unknown; slug?: unknown } | null };
    if (typeof uid !== "string" || !batch.has(uid)) continue;
    const id = game?.id;
    const slug = game?.slug;
    if (
      typeof id !== "number" ||
      !Number.isInteger(id) ||
      id <= 0 ||
      typeof slug !== "string" ||
      slug === ""
    )
      continue;
    let forUid = games.get(uid);
    if (forUid === undefined) {
      forUid = new Map();
      games.set(uid, forUid);
    }
    forUid.set(String(id), {
      catalog: "igdb",
      id: String(id),
      url: igdbGameUrl(slug),
    });
  }
  for (const [uid, pending] of batch) {
    const found = [...(games.get(uid)?.values() ?? [])];
    pending.resolve(found.length === 1 ? (found[0] as CatalogEntry) : null);
  }
}

/**
 * Settles each book's wait with the entry of the work found, whose preview, which came with it, goes into the
 * previews' cache: the web app asks for it next. Never rejects.
 */
async function settleBooks(
  lookup: Promise<Books>,
  waiting: ReadonlyMap<string, PendingMatch>,
  services: CatalogServices,
): Promise<void> {
  try {
    const books = await lookup;
    for (const [id, pending] of waiting) {
      const book = books.get(id) ?? null;
      if (book instanceof Error) {
        pending.reject(book);
        continue;
      }
      if (book !== null)
        services.cache.put(OPEN_LIBRARY_WORK_KEY_PREFIX + book.workId, {
          ok: true,
          preview: book.preview,
        });
      pending.resolve(book === null ? null : openLibraryEntry(book.workId));
    }
  } catch (error) {
    // Those settled already ignore it.
    for (const pending of waiting.values()) pending.reject(failureOf(error));
  }
}

/** The work an Open Library edition's page names, or `null` when it names none or several. */
async function lookUpEdition(
  editionId: string,
  services: CatalogServices,
): Promise<CachedMatch> {
  const workId = (await services.books.edition(editionId))?.workId;
  return workId === undefined ? null : openLibraryEntry(workId);
}

/** What a batch's waits are rejected with: a full queue passes, so it isn't cached. */
export function failureOf(error: unknown): Error {
  if (error instanceof QueueFullError) return new UncachedError(PROVIDER_BUSY);
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * The films of Letterboxd slugs, by the TMDB ids Wikidata holds for them, settling each slug's wait. A slug
 * is matched only when Wikidata gives it exactly one TMDB id. Never rejects.
 */
async function lookUpSlugs(
  films: readonly { readonly slug: string; readonly pending: PendingMatch }[],
  services: CatalogServices,
): Promise<void> {
  await Promise.all(
    chunks(films, WIKIDATA_MAX_SLUGS).map(async (batch) => {
      try {
        const ids = await services.queues
          .for("wikidata")
          .run(() =>
            services.wikidata.tmdbIdsOf([...new Set(batch.map((f) => f.slug))]),
          );
        for (const { slug, pending } of batch) {
          const [id, ...others] = ids.get(slug) ?? [];
          pending.resolve(
            id === undefined || others.length > 0
              ? null
              : { catalog: "tmdb", id, url: tmdbMovieUrl(id) },
          );
        }
      } catch (error) {
        for (const { pending } of batch) pending.reject(failureOf(error));
      }
    }),
  );
}

/**
 * The films of `boxd.it` codes: each code's slug, as a task on the `letterboxd` queue, then all the slugs
 * together (`lookUpSlugs`). Settles each code's wait; never rejects.
 */
async function lookUpCodes(
  codes: ReadonlyMap<string, PendingMatch>,
  services: CatalogServices,
): Promise<void> {
  const films: { slug: string; pending: PendingMatch }[] = [];
  await Promise.all(
    [...codes].map(async ([code, pending]) => {
      try {
        const slug = await services.queues
          .for("letterboxd")
          .run(() => services.shortLinks.slugOf(code));
        if (slug === null) pending.resolve(null);
        else films.push({ slug, pending });
      } catch (error) {
        pending.reject(failureOf(error));
      }
    }),
  );
  await lookUpSlugs(films, services);
}

/** One TMDB lookup, as a task on the `tmdb` queue. */
async function lookUp(
  query: TitleYearQuery | ImdbQuery,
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
