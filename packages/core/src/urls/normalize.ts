// URL normalization (SPEC §5.2): a stable key per page, used as the metadata cache key and as Item
// identity within a Source.
import { isHttpProtocol, siteOfHost } from "./http.ts";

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

/**
 * The key of an `http` or `https` URL, or undefined for anything else.
 *
 * Known services get their own key: `steam:app:<id>`, `gog:slug:<slug>`, `letterboxd:<code-or-slug>`,
 * `tmdb:movie:<id>`, `igdb:game:<slug>`. Any other URL becomes `url:` followed by its host without `www.`, its port when
 * not the default, its path without trailing slashes, and its query without tracking parameters. The
 * fragment and any user name or password are dropped.
 *
 * GOG URLs carry only a slug, so `gog:product:<id>` keys come from GOG's own data, not from here.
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
  return serviceKey(host, segments) ?? genericKey(parsed, host);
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

/** Starts every key of a GOG game known only by its slug (§5.2). */
const GOG_SLUG_KEY_PREFIX = "gog:slug:";
/** Where a GOG game page lives; the language is fixed, as the key keeps none. */
const GOG_GAME_PAGE = "https://www.gog.com/en/game/";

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
    ? `${GOG_GAME_PAGE}${encodeURIComponent(key.slice(GOG_SLUG_KEY_PREFIX.length))}`
    : undefined;
}

function serviceKey(
  host: string,
  segments: readonly string[],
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
      return slug === undefined
        ? undefined
        : `${GOG_SLUG_KEY_PREFIX}${slug.toLowerCase()}`;
    }
    case "boxd.it":
      return segments.length === 1 && first !== undefined
        ? `letterboxd:${first}`
        : undefined;
    case "letterboxd.com":
      return first === "film" && second !== undefined
        ? `letterboxd:${second.toLowerCase()}`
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
    default:
      return undefined;
  }
}

function genericKey(parsed: URL, host: string): string {
  const port = parsed.port === "" ? "" : `:${parsed.port}`;
  const path = parsed.pathname.replace(/\/+$/, "");
  const query = parsed.search
    .slice(1)
    .split("&")
    .filter((pair) => pair !== "" && !isTrackingParam(pair))
    .join("&");
  return `${GENERIC_KEY_PREFIX}${host}${port}${path}${query === "" ? "" : `?${query}`}`;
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
