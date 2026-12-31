// URL normalization (SPEC §5.2): a stable key per page, used as the metadata cache key and as Item
// identity within a Source.
import { isbn13Of } from "../model/isbn.ts";
import { isHttpProtocol, siteOfHost, withoutTrailingSlashes } from "./http.ts";

/** Starts every key of a URL that no known service claims, so it can never equal a service's key. */
export const GENERIC_KEY_PREFIX = "url:";

/** Query parameters that only track the visitor (§5.2), dropped from generic keys. Names are compared lower-case. */
const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "ref",
  "fbclid",
  "gclid",
]);
const TRACKING_PARAM_PREFIX = "utm_";

/** GOG's language segment, as in `gog.com/en/game/...` or `gog.com/pt-br/game/...`. */
const GOG_LANGUAGE = /^[a-z]{2}(-[a-z]{2})?$/;
const DIGITS = /^\d+$/;
/** A TMDB path segment: the id, optionally followed by `-` and a slug (`603-the-matrix`). */
const TMDB_SEGMENT = /^(\d+)(-|$)/;
/** An IGDB game slug: lower-case letters, digits and hyphens (`portal-2`, `hades--1`). */
const IGDB_SLUG = /^[a-z0-9-]+$/;
/** An Open Library work's or edition's id in a path, in either case. */
const OPEN_LIBRARY_WORK = /^OL[1-9]\d*W$/i;
const OPEN_LIBRARY_EDITION = /^OL[1-9]\d*M$/i;
/** Goodreads' language segment, as in `goodreads.com/en/book/show/...`. */
const GOODREADS_LANGUAGE = /^[a-z]{2}$/;
/** A Goodreads book's path segment: the id, optionally followed by a title (`104.Dune`, `104-dune`). */
const GOODREADS_BOOK = /^([1-9]\d*)(?:[.-]|$)/;

/**
 * The key of an `http` or `https` URL, or undefined for anything else.
 *
 * Known services get their own key: `steam:app:<id>`, `gog:slug:<slug>`, `letterboxd:<code-or-slug>`,
 * `tmdb:movie:<id>`, `igdb:game:<slug>`, `openlibrary:work:<id>`, `openlibrary:edition:<id>`,
 * `openlibrary:isbn:<ISBN-13>`, `goodreads:book:<id>`. Any other URL becomes `url:` followed by its host without `www.`, its port when
 * not the default, its path without trailing slashes, and its query without tracking parameters. The
 * fragment and any user name or password are dropped.
 *
 * A GOG URL carries only a slug, so it gives `gog:slug:<slug>`, unless its fragment names a product
 * (`#product=<id>`, which only a GOG Source writes, `gogPackGameUrl`): then `gog:product:<id>`.
 * IGDB's pages carry only a slug, so an IGDB game's key is `igdb:game:<slug>`: its catalog entry's URL
 * (§5.5) is that page, and the IGDB provider looks games up by slug.
 */
export function normalizeUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return undefined;
  }
  if (!isHttpProtocol(parsed.protocol)) return undefined;
  // The URL parser has already removed a default port.
  const host = siteOfHost(parsed.hostname);
  const segments = parsed.pathname.split("/").filter((s) => s !== "");
  return serviceKey(host, segments, parsed.hash) ?? genericKey(parsed, host);
}

/**
 * An `http` or `https` URL to keep as an Item's Target URL, or undefined for anything else: the URL as it is,
 * without tracking parameters, user name or password.
 */
export function withoutTracking(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (!isHttpProtocol(parsed.protocol)) return undefined;
  parsed.username = "";
  parsed.password = "";
  const query = keptQuery(parsed);
  // Only for a change, so that nothing else of the URL is written differently.
  if (`?${query}` !== parsed.search) parsed.search = query;
  return parsed.href;
}

/** Whether a key is a generic one, for a URL no known service claims. */
export function isGenericKey(key: string): boolean {
  return key.startsWith(GENERIC_KEY_PREFIX);
}

/**
 * The page a generic key stands for, at `https` unless `protocol` says otherwise: its host, port, path
 * and kept query. Every URL with that key shares one cache entry, so this, not the URL a user sent, is
 * what gets fetched.
 */
export function urlOfGenericKey(
  key: string,
  protocol: "https:" | "http:" = "https:",
): string | undefined {
  return isGenericKey(key)
    ? `${protocol}//${key.slice(GENERIC_KEY_PREFIX.length)}`
    : undefined;
}

/** Starts the key of a Steam app page, `steam:app:<appid>` (§5.2). */
export const STEAM_APP_KEY_PREFIX = "steam:app:";

/** Starts the key of an IGDB game page, `igdb:game:<slug>` (§5.2). */
export const IGDB_GAME_KEY_PREFIX = "igdb:game:";

/** Starts the key of an Open Library work's page, `openlibrary:work:<OL…W>` (§5.2). */
export const OPEN_LIBRARY_WORK_KEY_PREFIX = "openlibrary:work:";
/** Starts the key of an Open Library edition's page, `openlibrary:edition:<OL…M>` (§5.2). */
export const OPEN_LIBRARY_EDITION_KEY_PREFIX = "openlibrary:edition:";
/** Starts the key of an Open Library ISBN page, `openlibrary:isbn:<ISBN-13>` (§5.2). */
export const OPEN_LIBRARY_ISBN_KEY_PREFIX = "openlibrary:isbn:";
/** Starts the key of a Goodreads book page, `goodreads:book:<id>` (§5.2), which is never fetched (ADR 0004). */
export const GOODREADS_BOOK_KEY_PREFIX = "goodreads:book:";

/** Starts every key of a GOG game known only by its slug (§5.2). */
const GOG_SLUG_KEY_PREFIX = "gog:slug:";
/** Where a GOG game page lives; the language is fixed, as the key keeps none. */
const GOG_GAME_PAGE = "https://www.gog.com/en/game/";

/** The store page of a GOG game's slug, `https://www.gog.com/en/game/<slug>`: its key is `gog:slug:<slug>`. */
export function gogGameUrl(slug: string): string {
  return `${GOG_GAME_PAGE}${encodeURIComponent(slug)}`;
}

/** Starts the key of a GOG game that has no store page of its own (§5.2): `gog:product:<id>`. */
export const GOG_PRODUCT_KEY_PREFIX = "gog:product:";
/** The fragment `gogPackGameUrl` writes: `#product=<id>`. */
const GOG_PRODUCT_FRAGMENT = /^#product=([1-9]\d*)$/;

/**
 * The Target URL of a GOG game sold inside a pack (§6): the pack's page, `https://www.gog.com/en/game/<slug>`,
 * with the game's product id in its fragment, so its key is `gog:product:<id>` and the pack's other games
 * stay apart. The fragment never reaches GOG.
 */
export function gogPackGameUrl(slug: string, productId: string): string {
  return `${gogGameUrl(slug)}#product=${productId}`;
}

/** Whether a key is a `gog:product:<id>` one, which no provider handles: its preview is its row's. */
export function isGogProductKey(key: string): boolean {
  return (
    key.startsWith(GOG_PRODUCT_KEY_PREFIX) &&
    key.length > GOG_PRODUCT_KEY_PREFIX.length
  );
}

/** Whether a key is a `gog:slug:<slug>` one. */
export function isGogSlugKey(key: string): boolean {
  return (
    key.startsWith(GOG_SLUG_KEY_PREFIX) &&
    key.length > GOG_SLUG_KEY_PREFIX.length
  );
}

/**
 * The page a `gog:slug:<slug>` key stands for, `https://www.gog.com/en/game/<slug>`, whatever language
 * segment the URL a user sent had. The key stays as it is, so Item identity and the cache key don't
 * change when GOG gets its own provider. Undefined for any other key, `gog:product:<id>` included.
 */
export function urlOfGogSlugKey(key: string): string | undefined {
  return isGogSlugKey(key)
    ? gogGameUrl(key.slice(GOG_SLUG_KEY_PREFIX.length))
    : undefined;
}

function serviceKey(
  host: string,
  segments: readonly string[],
  hash: string,
): string | undefined {
  const [first, second, third] = segments;
  switch (host) {
    case "store.steampowered.com":
      return first === "app" && second !== undefined && DIGITS.test(second)
        ? `${STEAM_APP_KEY_PREFIX}${second}`
        : undefined;
    case "gog.com": {
      // `/game/<slug>` or `/<language>/game/<slug>`.
      const slug =
        first === "game"
          ? second
          : first !== undefined && GOG_LANGUAGE.test(first) && second === "game"
            ? third
            : undefined;
      if (slug === undefined) return undefined;
      const product = GOG_PRODUCT_FRAGMENT.exec(hash)?.[1];
      return product === undefined
        ? `${GOG_SLUG_KEY_PREFIX}${slug.toLowerCase()}`
        : `${GOG_PRODUCT_KEY_PREFIX}${product}`;
    }
    case "boxd.it":
      return segments.length === 1 && first !== undefined
        ? `letterboxd:${first}`
        : undefined;
    case "letterboxd.com":
      // A film's page, or a member's review of it, with or without a rewatch number after (§5.2). A
      // member's other pages of the film (`…/<slug>/activity/`) aren't the review.
      if (first === "film" && second !== undefined)
        return `letterboxd:${second.toLowerCase()}`;
      return first !== undefined &&
        second === "film" &&
        third !== undefined &&
        (segments.length === 3 ||
          (segments.length === 4 && DIGITS.test(segments[3] ?? "")))
        ? `letterboxd:${third.toLowerCase()}`
        : undefined;
    case "themoviedb.org": {
      const id =
        first === "movie" && second !== undefined
          ? TMDB_SEGMENT.exec(second)?.[1]
          : undefined;
      return id === undefined ? undefined : `tmdb:movie:${id}`;
    }
    case "igdb.com": {
      const slug = second?.toLowerCase();
      return first === "games" &&
        slug !== undefined &&
        third === undefined &&
        IGDB_SLUG.test(slug)
        ? `${IGDB_GAME_KEY_PREFIX}${slug}`
        : undefined;
    }
    case "openlibrary.org": {
      if (second === undefined) return undefined;
      if (first === "works" && OPEN_LIBRARY_WORK.test(second))
        return `${OPEN_LIBRARY_WORK_KEY_PREFIX}${second.toUpperCase()}`;
      if (first === "books" && OPEN_LIBRARY_EDITION.test(second))
        return `${OPEN_LIBRARY_EDITION_KEY_PREFIX}${second.toUpperCase()}`;
      const isbn = first === "isbn" ? isbn13Of(second) : undefined;
      return isbn === undefined
        ? undefined
        : `${OPEN_LIBRARY_ISBN_KEY_PREFIX}${isbn}`;
    }
    case "goodreads.com": {
      const [book, show, title] =
        first !== undefined && GOODREADS_LANGUAGE.test(first)
          ? segments.slice(1)
          : segments;
      const id =
        book === "book" && show === "show" && title !== undefined
          ? GOODREADS_BOOK.exec(title)?.[1]
          : undefined;
      return id === undefined ? undefined : `${GOODREADS_BOOK_KEY_PREFIX}${id}`;
    }
    default:
      return undefined;
  }
}

function genericKey(parsed: URL, host: string): string {
  const port = parsed.port === "" ? "" : `:${parsed.port}`;
  const path = withoutTrailingSlashes(parsed.pathname);
  const query = keptQuery(parsed);
  return `${GENERIC_KEY_PREFIX}${host}${port}${path}${query === "" ? "" : `?${query}`}`;
}

/** The query without tracking parameters and the leading `?`, each other one as it was written. */
function keptQuery(url: URL): string {
  return url.search
    .slice(1)
    .split("&")
    .filter((pair) => pair !== "" && !isTrackingParam(pair))
    .join("&");
}

function isTrackingParam(pair: string): boolean {
  const raw = pair.split("=", 1)[0] ?? "";
  let name: string;
  try {
    name = decodeURIComponent(raw.replace(/\+/g, " ")).toLowerCase();
  } catch {
    return false; // Malformed escapes: not a name we know, so keep it.
  }
  return TRACKING_PARAMS.has(name) || name.startsWith(TRACKING_PARAM_PREFIX);
}
