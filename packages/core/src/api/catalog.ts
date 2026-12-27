// The shapes of `POST /api/catalog/match` (SPEC §12.2), shared by the web app and the server, and the
// title comparison of §5.5.4's exact-match rule.
import type {
  CatalogEntry,
  GogProductQuery,
  GoodreadsQuery,
  IsbnQuery,
  ItemCatalogQuery,
  TitleYearQuery,
} from "../model/types.ts";

export const CATALOG_MATCH_PATH = "/api/catalog/match";

/** Most queries in one request *(default, §12.2)*. */
export const MAX_CATALOG_QUERIES = 500;

/** Longest title accepted, in characters. Longer ones are refused with the whole request. */
export const MAX_CATALOG_TITLE_LENGTH = 500;

/**
 * Earliest year accepted. Year 0 is refused: TMDB may read a `year` of 0 as no year at all, and a
 * search without a year could accept a film from any year (docs/measurements/F1.md §5).
 */
export const MIN_CATALOG_YEAR = 1;

/** Latest year accepted: TMDB's `year` parameter takes four digits. */
export const MAX_CATALOG_YEAR = 9999;

/**
 * Most digits in an IMDb id. IMDb's ids have 7 or 8; this leaves room, and bounds the TMDB path and
 * the cache key.
 */
export const MAX_IMDB_ID_DIGITS = 10;

/** An IMDb title id, such as `tt0816692`. Compared lower-case. */
export const IMDB_ID = new RegExp(`^tt\\d{1,${MAX_IMDB_ID_DIGITS}}$`, "i");

/**
 * Most digits in a Steam appid. Steam's have up to 7 today; this leaves room, and bounds the IGDB query
 * and the cache key.
 */
export const MAX_STEAM_APP_ID_DIGITS = 10;

/** A Steam appid, such as `620`: digits, no leading zero. */
export const STEAM_APP_ID = new RegExp(
  `^[1-9]\\d{0,${MAX_STEAM_APP_ID_DIGITS - 1}}$`,
);

/**
 * Most digits in a GOG product id. GOG's have up to 10 today (`2093619782`); this bounds the IGDB query
 * and the cache key.
 */
export const MAX_GOG_PRODUCT_ID_DIGITS = 12;

/** A GOG product id, such as `1207658924` (Fallout Classic's is `1`): digits, no leading zero. */
export const GOG_PRODUCT_ID = new RegExp(
  `^[1-9]\\d{0,${MAX_GOG_PRODUCT_ID_DIGITS - 1}}$`,
);

/**
 * A Letterboxd film's slug, such as `heat-1995`, lower-case. Some are `film:80033`. It goes into a query
 * of Wikidata's, so it allows nothing else.
 */
export const LETTERBOXD_SLUG = /^[a-z0-9:_-]{1,200}$/;

/** The code of a `boxd.it` short link, such as `2bg8`. Its case matters. */
export const BOXD_CODE = /^[A-Za-z0-9]{1,20}$/;

/**
 * Most digits in the id of an Open Library work or edition, or of a Goodreads book. Theirs have up to 8 and
 * 9 today; this leaves room, and bounds Open Library's query and the cache key.
 */
export const MAX_BOOK_ID_DIGITS = 12;

/** An Open Library work's id, such as `OL893414W`. */
export const OPEN_LIBRARY_WORK_ID = new RegExp(
  `^OL[1-9]\\d{0,${MAX_BOOK_ID_DIGITS - 1}}W$`,
);

/** An Open Library edition's id, such as `OL17952222M`. */
export const OPEN_LIBRARY_EDITION_ID = new RegExp(
  `^OL[1-9]\\d{0,${MAX_BOOK_ID_DIGITS - 1}}M$`,
);

/** A Goodreads book id, such as `104`: digits, no leading zero. */
export const GOODREADS_BOOK_ID = new RegExp(
  `^[1-9]\\d{0,${MAX_BOOK_ID_DIGITS - 1}}$`,
);

/** An IMDb title id: TMDB's `/find` (§5.5.4). */
export interface ImdbQuery {
  readonly imdbId: string;
}

/** A Steam appid: IGDB's `external_games` with source 1, Steam (§5.5.4). */
export interface SteamAppQuery {
  readonly steamAppId: string;
}

/** A Letterboxd film's slug: the TMDB id Wikidata holds for it (§5.5.4). */
export interface LetterboxdSlugQuery {
  readonly letterboxdSlug: string;
}

/** A `boxd.it` short link's code: the slug it redirects to, then as `LetterboxdSlugQuery` (§5.5.4). */
export interface BoxdCodeQuery {
  readonly boxdCode: string;
}

/**
 * An Open Library work's or edition's id: the work itself, which needs no lookup (`entryOfCatalogQuery`), or
 * the one the edition's page names (§5.5.4).
 */
export interface OpenLibraryQuery {
  readonly openLibraryId: string;
}

/** Every query the catalog match takes. A GOG product id asks IGDB's `external_games` with source 5, GOG. */
export type CatalogQuery =
  | TitleYearQuery
  | ImdbQuery
  | LetterboxdSlugQuery
  | BoxdCodeQuery
  | SteamAppQuery
  | GogProductQuery
  | IsbnQuery
  | GoodreadsQuery
  | OpenLibraryQuery;

export interface CatalogMatchRequest {
  readonly queries: readonly CatalogQuery[];
}

/** Why a query has no answer this time. */
export interface CatalogMatchError {
  readonly error: string;
  /** Set when the server didn't look the query up this time because it was busy: ask again later. */
  readonly retryLater?: true;
}

/** The catalog entry, `null` when the Catalog has no exact match, or why there is no answer. */
export type CatalogMatch = CatalogEntry | null | CatalogMatchError;

/** One match for every query, in request order. */
export interface CatalogMatchResponse {
  readonly matches: readonly CatalogMatch[];
}

/** Tells an error from a catalog entry or `null`, or from a parsed request. */
export function isCatalogMatchError<T extends object | null>(
  value: T | CatalogMatchError,
): value is CatalogMatchError {
  return value !== null && "error" in value;
}

/** Tells an IMDb query from the others. */
export function isImdbQuery(query: CatalogQuery): query is ImdbQuery {
  return "imdbId" in query;
}

/** Tells a Letterboxd slug query from the others. */
export function isLetterboxdSlugQuery(
  query: CatalogQuery,
): query is LetterboxdSlugQuery {
  return "letterboxdSlug" in query;
}

/** Tells a `boxd.it` code query from the others. */
export function isBoxdCodeQuery(query: CatalogQuery): query is BoxdCodeQuery {
  return "boxdCode" in query;
}

/** Tells a Steam appid query from the others. */
export function isSteamAppQuery(query: CatalogQuery): query is SteamAppQuery {
  return "steamAppId" in query;
}

/** Tells a GOG product id query from the others, an Item's `catalogQuery` included. */
export function isGogProductQuery(
  query: CatalogQuery | ItemCatalogQuery,
): query is GogProductQuery {
  return "gogProductId" in query;
}

/** Tells a film's title and year from the other queries an Item may hold. */
export function isTitleYearQuery(
  query: CatalogQuery | ItemCatalogQuery,
): query is TitleYearQuery {
  return "title" in query;
}

/** Tells a query with an ISBN, with or without a Goodreads book id, from the others. */
export function isIsbnQuery(
  query: CatalogQuery | ItemCatalogQuery,
): query is IsbnQuery {
  return "isbn" in query;
}

/** Tells a query with only a Goodreads book id from the others. */
export function isGoodreadsQuery(
  query: CatalogQuery | ItemCatalogQuery,
): query is GoodreadsQuery {
  return "goodreadsId" in query && !("isbn" in query);
}

/** Tells an Open Library id query from the others. */
export function isOpenLibraryQuery(
  query: CatalogQuery,
): query is OpenLibraryQuery {
  return "openLibraryId" in query;
}

/** The catalog entry of an Open Library work (§5.5.4). */
export function openLibraryEntry(workId: string): CatalogEntry {
  return {
    catalog: "openlibrary",
    id: workId,
    url: `https://openlibrary.org/works/${workId}`,
  };
}

/** The catalog entry a query names by itself, with nothing to look up: an Open Library work's. */
export function entryOfCatalogQuery(
  query: CatalogQuery,
): CatalogEntry | undefined {
  return isOpenLibraryQuery(query) &&
    OPEN_LIBRARY_WORK_ID.test(query.openLibraryId)
    ? openLibraryEntry(query.openLibraryId)
    : undefined;
}

/** The page of an IGDB game: a catalog entry's `url`, whose key is `igdb:game:<slug>` (§5.2). */
export function igdbGameUrl(slug: string): string {
  return `https://www.igdb.com/games/${slug}`;
}

/** The page of a TMDB film: a catalog entry's `url`. */
export function tmdbMovieUrl(id: string | number): string {
  return `https://www.themoviedb.org/movie/${id}`;
}

/**
 * A title as §5.5.4's rule compares it: in Unicode NFC, typographic punctuation (dashes, curly quotes,
 * the ellipsis character) mapped to ASCII, then lower-case. Diacritics are kept (docs/measurements/F1.md
 * §5); NFC only makes a decomposed "Léon" the same as a composed one.
 */
export function comparableTitle(title: string): string {
  return title
    .normalize("NFC")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .toLowerCase();
}
