// Types and Catalogs (SPEC §5.5): the Type a URL implies, the Catalog a Type implies, and the query that
// looks an Item's catalog entry up.
import type { CatalogQuery } from "../api/catalog.ts";
import {
  GOG_PRODUCT_ID,
  IMDB_ID,
  isGogProductQuery,
  STEAM_APP_ID,
} from "../api/catalog.ts";
import { isHttpProtocol, siteOfHost } from "../urls/http.ts";
import { normalizeUrl, STEAM_APP_KEY_PREFIX } from "../urls/normalize.ts";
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

/**
 * The Type a Target URL implies, for the Items of a `mixed` Source (§5.5.1): Steam, GOG and IGDB pages
 * are games; Letterboxd, TMDB and IMDb pages are films. Any other URL implies none.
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
 * asks with its Source row's `catalogQuery`, or else with the id of its IMDb Target URL. A game (IGDB)
 * asks with the appid of its Steam Target URL, whether it came from a Source or was added by hand, or
 * with the GOG product id its `catalogQuery` holds: its GOG Source row's, or its GOG page's.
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
  if (catalog !== "tmdb") return undefined;
  if (item.catalogQuery !== undefined && !isGogProductQuery(item.catalogQuery))
    return { title: item.catalogQuery.title, year: item.catalogQuery.year };
  const imdbId =
    item.targetUrl === undefined ? undefined : imdbIdOfUrl(item.targetUrl);
  return imdbId === undefined ? undefined : { imdbId };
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
