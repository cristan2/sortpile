// The shapes of `POST /api/catalog/match` (SPEC §12.2), shared by the web app and the server, and the
// title comparison of §5.5.4's exact-match rule.
import type { CatalogEntry } from "../model/types.ts";

export const CATALOG_MATCH_PATH = "/api/catalog/match";

/** Most queries in one request *(default, §12.2)*. */
export const MAX_CATALOG_QUERIES = 500;

/** Longest title accepted, in characters. Longer ones are refused with the whole request. */
export const MAX_CATALOG_TITLE_LENGTH = 500;

/** Latest year accepted: TMDB's `year` parameter takes four digits. */
export const MAX_CATALOG_YEAR = 9999;

/** An IMDb title id, such as `tt0816692`. Compared lower-case. */
export const IMDB_ID = /^tt\d+$/i;

/** A film's title and year, as a Source row gave them (an Item's `catalogQuery`). */
export interface TitleYearQuery {
  readonly title: string;
  readonly year: number;
}

/** An IMDb title id. */
export interface ImdbQuery {
  readonly imdbId: string;
}

export type CatalogQuery = TitleYearQuery | ImdbQuery;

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

/** Tells an IMDb query from a title and year. */
export function isImdbQuery(query: CatalogQuery): query is ImdbQuery {
  return "imdbId" in query;
}

/** The page of a TMDB film: a catalog entry's `url`. */
export function tmdbMovieUrl(id: string | number): string {
  return `https://www.themoviedb.org/movie/${id}`;
}

/**
 * A title as §5.5.4's rule compares it: typographic punctuation (dashes, curly quotes, the ellipsis
 * character) mapped to ASCII, then lower-case. Diacritics are kept (docs/measurements/F1.md §5).
 */
export function comparableTitle(title: string): string {
  return title
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .toLowerCase();
}
