// Types and Catalogs (SPEC §5.5): the Type a URL implies, the Catalog a Type implies, and the query that
// looks an Item's catalog entry up.
import type {
  BoxdCodeQuery,
  CatalogQuery,
  LetterboxdSlugQuery,
  OpenLibraryQuery,
} from "../api/catalog.ts";
import {
  BOXD_CODE,
  GOG_PRODUCT_ID,
  GOODREADS_BOOK_ID,
  IMDB_ID,
  isGogProductQuery,
  isGoodreadsQuery,
  isIsbnQuery,
  isTitleYearQuery,
  LETTERBOXD_SLUG,
  OPEN_LIBRARY_EDITION_ID,
  OPEN_LIBRARY_WORK_ID,
  STEAM_APP_ID,
} from "../api/catalog.ts";
import { isHttpProtocol, siteOfHost } from "../urls/http.ts";
import {
  GOODREADS_BOOK_KEY_PREFIX,
  isGenericKey,
  normalizeUrl,
  OPEN_LIBRARY_EDITION_KEY_PREFIX,
  OPEN_LIBRARY_ISBN_KEY_PREFIX,
  OPEN_LIBRARY_WORK_KEY_PREFIX,
  STEAM_APP_KEY_PREFIX,
} from "../urls/normalize.ts";
import { isbn13Of } from "./isbn.ts";
import type {
  Catalog,
  GoodreadsQuery,
  IsbnQuery,
  Item,
  ItemCatalogQuery,
  ItemType,
  MetadataMode,
} from "./types.ts";

/** The Catalog of each Type that has one (§5.5.2). */
const CATALOG_OF_TYPE: Partial<Record<ItemType, Catalog>> = {
  game: "igdb",
  film: "tmdb",
  book: "openlibrary",
};

/** The Catalog a Type implies (§5.5.2), or undefined for a Type with none. */
export function catalogOfType(type: ItemType | undefined): Catalog | undefined {
  return type === undefined ? undefined : CATALOG_OF_TYPE[type];
}

/** The Type of each service's normalized key (§5.2), by the key's prefix. */
const TYPE_OF_KEY: readonly (readonly [string, ItemType])[] = [
  ["steam:", "game"],
  ["gog:", "game"],
  ["igdb:", "game"],
  ["letterboxd:", "film"],
  ["tmdb:", "film"],
  ["openlibrary:", "book"],
  ["goodreads:", "book"],
];

/**
 * The Type a Target URL implies, for the Items of a `mixed` Source (§5.5.1): Steam, GOG and IGDB pages
 * are games; Letterboxd, TMDB and IMDb pages are films; Open Library and Goodreads book pages are books. Any
 * other URL implies none.
 */
export function typeOfUrl(targetUrl: string): ItemType | undefined {
  const key = normalizeUrl(targetUrl);
  if (key === undefined) return undefined;
  for (const [prefix, type] of TYPE_OF_KEY)
    if (key.startsWith(prefix)) return type;
  return imdbIdOfUrl(targetUrl) !== undefined ? "film" : undefined;
}

/** IMDb's hosts, without `www.`: the site and its mobile site. */
const IMDB_HOSTS: ReadonlySet<string> = new Set(["imdb.com", "m.imdb.com"]);

/**
 * The IMDb title id of an IMDb title page (`imdb.com/title/tt0816692/…`), lower-case, or undefined for
 * any other URL.
 */
export function imdbIdOfUrl(targetUrl: string): string | undefined {
  const parsed = parse(targetUrl);
  if (parsed === undefined || !IMDB_HOSTS.has(siteOfHost(parsed.hostname)))
    return undefined;
  const [first, second] = parsed.pathname.split("/").filter((s) => s !== "");
  return first === "title" && second !== undefined && IMDB_ID.test(second)
    ? second.toLowerCase()
    : undefined;
}

/**
 * Whether a lookup knows a URL's page better than the page describes itself (§18.5): a known service's, by its
 * key (§5.2), or an IMDb title page, which has no key of its own.
 */
export function hasLookup(targetUrl: string): boolean {
  const key = normalizeUrl(targetUrl);
  return (
    (key !== undefined && !isGenericKey(key)) ||
    imdbIdOfUrl(targetUrl) !== undefined
  );
}

/** Starts the key of a Letterboxd film link (§5.2), whose rest is the film's slug or its short link's code. */
const LETTERBOXD_KEY_PREFIX = "letterboxd:";

/**
 * The query that finds the film of a Letterboxd link (§5.5.4): its slug for `letterboxd.com/film/<slug>/`,
 * its code for `boxd.it/<code>`. Undefined for any other URL.
 */
export function letterboxdQueryOfUrl(
  targetUrl: string,
): LetterboxdSlugQuery | BoxdCodeQuery | undefined {
  const key = normalizeUrl(targetUrl);
  if (key?.startsWith(LETTERBOXD_KEY_PREFIX) !== true) return undefined;
  const id = key.slice(LETTERBOXD_KEY_PREFIX.length);
  const parsed = parse(targetUrl);
  if (parsed !== undefined && siteOfHost(parsed.hostname) === "boxd.it")
    return BOXD_CODE.test(id) ? { boxdCode: id } : undefined;
  return LETTERBOXD_SLUG.test(id) ? { letterboxdSlug: id } : undefined;
}

/**
 * The query that finds the book of an Open Library or Goodreads link (§5.5.4): the ISBN of an ISBN page, the
 * id of a work's, an edition's or a Goodreads book's. Undefined for any other URL.
 */
export function bookQueryOfUrl(
  targetUrl: string,
): IsbnQuery | GoodreadsQuery | OpenLibraryQuery | undefined {
  const key = normalizeUrl(targetUrl);
  if (key === undefined) return undefined;
  const after = (prefix: string) =>
    key.startsWith(prefix) ? key.slice(prefix.length) : undefined;
  const isbn = after(OPEN_LIBRARY_ISBN_KEY_PREFIX);
  if (isbn !== undefined) return { isbn };
  const goodreadsId = after(GOODREADS_BOOK_KEY_PREFIX);
  if (goodreadsId !== undefined)
    return GOODREADS_BOOK_ID.test(goodreadsId) ? { goodreadsId } : undefined;
  const openLibraryId =
    after(OPEN_LIBRARY_WORK_KEY_PREFIX) ??
    after(OPEN_LIBRARY_EDITION_KEY_PREFIX);
  return openLibraryId !== undefined &&
    (OPEN_LIBRARY_WORK_ID.test(openLibraryId) ||
      OPEN_LIBRARY_EDITION_ID.test(openLibraryId))
    ? { openLibraryId }
    : undefined;
}

/** Whether a URL is a Goodreads book page, which is never fetched (ADR 0004). */
function isGoodreadsBook(targetUrl: string): boolean {
  return (
    normalizeUrl(targetUrl)?.startsWith(GOODREADS_BOOK_KEY_PREFIX) === true
  );
}

/**
 * The metadata mode of an Item the user adds by hand, or by a text file, where its Own pile or
 * Source doesn't use shared metadata (§5.5.3): `catalog` for an IMDb or
 * Letterboxd film link or a Goodreads book link, whose own page refuses to be read while the link names the
 * thing exactly; `target` for any other.
 */
export function handAddedMetadataMode(
  targetUrl: string | undefined,
): MetadataMode {
  return targetUrl !== undefined &&
    (imdbIdOfUrl(targetUrl) !== undefined ||
      letterboxdQueryOfUrl(targetUrl) !== undefined ||
      isGoodreadsBook(targetUrl))
    ? "catalog"
    : "target";
}

function parse(url: string): URL | undefined {
  try {
    const parsed = new URL(url.trim());
    return isHttpProtocol(parsed.protocol) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The query that looks an Item's catalog entry up (§5.5.4), or undefined when it needs none: it has an
 * entry already, or its Type's Catalog can't be asked, or it has nothing to ask with. A film (TMDB)
 * asks with its Source row's `catalogQuery`, or else with the id its IMDb or Letterboxd Target URL holds. A game (IGDB)
 * asks with the appid of its Steam Target URL, whether it came from a Source or was added by hand, or
 * with the GOG product id its `catalogQuery` holds: its GOG Source row's, or its GOG page's. A book (Open
 * Library) asks with the ISBN and Goodreads book id of its `catalogQuery`, or else with what its Open Library
 * or Goodreads Target URL names.
 */
export function neededCatalogQuery(
  item: Pick<Item, "catalogEntry" | "type" | "targetUrl" | "catalogQuery">,
): CatalogQuery | undefined {
  if (item.catalogEntry !== undefined) return undefined;
  const catalog = catalogOfType(item.type);
  if (catalog === "igdb") {
    const appId = steamAppIdOfUrl(item.targetUrl);
    if (appId !== undefined) return { steamAppId: appId };
    const query = item.catalogQuery;
    return query !== undefined &&
      isGogProductQuery(query) &&
      GOG_PRODUCT_ID.test(query.gogProductId)
      ? { gogProductId: query.gogProductId }
      : undefined;
  }
  if (catalog === "openlibrary")
    return (
      bookQueryOf(item.catalogQuery) ??
      (item.targetUrl === undefined
        ? undefined
        : bookQueryOfUrl(item.targetUrl))
    );
  if (catalog !== "tmdb") return undefined;
  if (item.catalogQuery !== undefined && isTitleYearQuery(item.catalogQuery))
    return { title: item.catalogQuery.title, year: item.catalogQuery.year };
  if (item.targetUrl === undefined) return undefined;
  const imdbId = imdbIdOfUrl(item.targetUrl);
  return imdbId === undefined
    ? letterboxdQueryOfUrl(item.targetUrl)
    : { imdbId };
}

/** Whether an Item's `catalogQuery` is a book's: its ISBN, its Goodreads book id or both. */
export function isBookQuery(
  query: ItemCatalogQuery | undefined,
): query is IsbnQuery | GoodreadsQuery {
  return query !== undefined && (isIsbnQuery(query) || isGoodreadsQuery(query));
}

/**
 * What a book's own `catalogQuery` asks, with its ISBN as an ISBN-13. An ISBN with a wrong check digit and a
 * malformed id are left out; undefined when nothing is left, or when it is another Type's query.
 */
function bookQueryOf(
  query: ItemCatalogQuery | undefined,
): IsbnQuery | GoodreadsQuery | undefined {
  if (!isBookQuery(query)) return undefined;
  const isbn = query.isbn === undefined ? undefined : isbn13Of(query.isbn);
  const goodreadsId =
    query.goodreadsId !== undefined && GOODREADS_BOOK_ID.test(query.goodreadsId)
      ? query.goodreadsId
      : undefined;
  if (isbn === undefined)
    return goodreadsId === undefined ? undefined : { goodreadsId };
  return { isbn, ...(goodreadsId === undefined ? {} : { goodreadsId }) };
}

/** The appid of a Steam app page (`store.steampowered.com/app/620/…`), or undefined for any other URL. */
export function steamAppIdOfUrl(
  targetUrl: string | undefined,
): string | undefined {
  const key = targetUrl === undefined ? undefined : normalizeUrl(targetUrl);
  if (key?.startsWith(STEAM_APP_KEY_PREFIX) !== true) return undefined;
  const appId = key.slice(STEAM_APP_KEY_PREFIX.length);
  return STEAM_APP_ID.test(appId) ? appId : undefined;
}
