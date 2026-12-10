// Types and Catalogs (SPEC §5.5): the Type a URL implies, the Catalog a Type implies, and the query that
// looks an Item's catalog entry up.
import type { CatalogQuery } from "../api/catalog.ts";
import { IMDB_ID } from "../api/catalog.ts";
import { isHttpProtocol, siteOfHost } from "../urls/http.ts";
import { normalizeUrl } from "../urls/normalize.ts";
import type { Catalog, Item, ItemType } from "./types.ts";

/** The Catalog of each Type that has one (§5.5.2). Open Library for books comes after the prototype. */
const CATALOG_OF_TYPE: Partial<Record<ItemType, Catalog>> = {
  game: "igdb",
  film: "tmdb",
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
];

/** The host of IGDB's pages: a game's is `igdb.com/games/<slug>`. Normalization has no key for it (§5.2). */
const IGDB_HOST = "igdb.com";

/**
 * The Type a Target URL implies, for the Items of a `mixed` Source (§5.5.1): Steam, GOG and IGDB pages
 * are games; Letterboxd, TMDB and IMDb pages are films. Any other URL implies none.
 */
export function typeOfUrl(targetUrl: string): ItemType | undefined {
  const key = normalizeUrl(targetUrl);
  if (key === undefined) return undefined;
  for (const [prefix, type] of TYPE_OF_KEY)
    if (key.startsWith(prefix)) return type;
  if (imdbIdOfUrl(targetUrl) !== undefined) return "film";
  const parsed = parse(targetUrl);
  if (
    parsed !== undefined &&
    siteOfHost(parsed.hostname) === IGDB_HOST &&
    parsed.pathname.startsWith("/games/")
  )
    return "game";
  return undefined;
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
 * entry already, or its Type's Catalog can't be asked, or it has nothing to ask with. Only TMDB (films)
 * answers today: an Item asks with its Source row's `catalogQuery`, or else with the id of its IMDb
 * Target URL. IGDB's matches come in milestone G.
 */
export function neededCatalogQuery(item: Item): CatalogQuery | undefined {
  if (item.catalogEntry !== undefined) return undefined;
  if (catalogOfType(item.type) !== "tmdb") return undefined;
  if (item.catalogQuery !== undefined)
    return { title: item.catalogQuery.title, year: item.catalogQuery.year };
  const imdbId =
    item.targetUrl === undefined ? undefined : imdbIdOfUrl(item.targetUrl);
  return imdbId === undefined ? undefined : { imdbId };
}
