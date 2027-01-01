// The shapes of `POST /api/previews` (SPEC §12.2), shared by the web app and the server.
import type { Preview } from "../model/types.ts";
import { normalizeUrl } from "../urls/normalize.ts";

export const PREVIEWS_PATH = "/api/previews";

/** Most URLs in one request. */
export const MAX_PREVIEW_URLS = 500;

/**
 * How old a preview may get before it is fetched again: 7 days *(default, §12.3)*. The server's cache
 * and the web app's Items both use it, so an Item never asks for a preview the cache still holds.
 */
export const PREVIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How old a book's preview may get before it is fetched again: 90 days *(default, §12.3)*. A book's details
 * rarely change, and Open Library asks for restraint.
 */
export const BOOK_PREVIEW_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/** Starts every key of an Open Library page (§5.2). */
const OPEN_LIBRARY_KEY_PREFIX = "openlibrary:";

/** Whether a normalized key is an Open Library page's, whose preview is a book's. */
export function isOpenLibraryKey(key: string): boolean {
  return key.startsWith(OPEN_LIBRARY_KEY_PREFIX);
}

/** Whether a Metadata URL's preview may get as old as `BOOK_PREVIEW_MAX_AGE_MS`. */
export function isBookPreviewUrl(url: string): boolean {
  // A cheap test spares every other URL a normalization.
  if (!url.toLowerCase().includes("openlibrary.org")) return false;
  const key = normalizeUrl(url);
  return key !== undefined && isOpenLibraryKey(key);
}

/**
 * How old a fetched Price may get before it is fetched again: 1 day *(default, §5.7.6)*. Prices change
 * faster than the rest of a preview.
 */
export const PRICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a preview was fetched before the server kept every store fact it keeps now (§5.1), so it is out
 * of date whatever its age (§12.3). It looks at `hasDemo`, the last fact added, which the Steam provider
 * always gives: a fact it may leave out would make a preview out of date for ever.
 */
export function lacksStoreFacts(preview: Preview): boolean {
  return (
    preview.storeFacts !== undefined && preview.storeFacts.hasDemo === undefined
  );
}

/** Starts every key of a TMDB film's page (§5.2). A TMDB series page has no such key. */
export const TMDB_FILM_KEY_PREFIX = "tmdb:movie:";

/**
 * Whether the preview of a normalized key is a TMDB film's from before its runtime was kept (§5.1), so it is
 * out of date whatever its age (§12.3). It goes by the key and not by the preview's site, which a TMDB series
 * page has too: that one never gets a runtime, and would be out of date for ever.
 */
export function lacksRuntime(
  preview: Preview,
  key: string | undefined,
): boolean {
  return (
    preview.runtime === undefined &&
    key?.startsWith(TMDB_FILM_KEY_PREFIX) === true
  );
}

/** Longest URL accepted, in characters. Longer ones are refused with the whole request. */
export const MAX_PREVIEW_URL_LENGTH = 2048;

export interface PreviewsRequest {
  readonly urls: readonly string[];
  /** The Store country (§5.7.3), as a two-letter code: the only part of the Settings the server sees (ADR 0002). */
  readonly country?: string;
}

/** Why a URL has no preview: not a URL, no provider for it, or a fetch that failed or was refused. */
export interface PreviewError {
  readonly error: string;
  /** Set when the server didn't fetch the URL this time because it was busy: ask again later. */
  readonly retryLater?: true;
}

/**
 * A Preview as the server answers it. `providerTags` (§5.3) belong to the Item, not to its `preview`,
 * so the web app moves them there. Missing when the provider has none to give.
 */
export interface FetchedPreview extends Preview {
  readonly providerTags?: readonly string[];
  /** A page's JSON-LD `@type`, as given, for the web app to map to an Item type (§5.5.1). Not stored. */
  readonly pageType?: string;
  /**
   * Set when the store's Price couldn't be fetched this time (an IsThereAnyDeal or GOG failure), so the
   * preview has none: the web app keeps the Price it had, shown as one it couldn't update (§5.7.6),
   * rather than dropping it. Not stored.
   */
  readonly priceFailed?: true;
  /**
   * A GOG game page's product id, from its JSON-LD `sku` (`"2093619782"`), set only for `gog:slug:` keys.
   * What GOG's Prices (§5.7.2) and catalog entry (§5.5.4) are asked by: the web app keeps it as the Item's
   * `catalogQuery`. Not stored in the preview.
   */
  readonly gogProductId?: string;
}

export type PreviewResult = FetchedPreview | PreviewError;

/** One entry for every distinct URL of the request, keyed by the URL exactly as it was sent. */
export interface PreviewsResponse {
  readonly previews: Readonly<Record<string, PreviewResult>>;
}

/** Tells an error from a Preview, or from a parsed request. */
export function isPreviewError<T extends object>(
  value: T | PreviewError,
): value is PreviewError {
  return "error" in value;
}
