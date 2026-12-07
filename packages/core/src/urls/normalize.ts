// URL normalization (SPEC §5.2): a stable key per page, used as the metadata cache key and as Item
// identity within a Source.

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

/**
 * The key of an `http` or `https` URL, or undefined for anything else.
 *
 * Known services get their own key: `steam:app:<id>`, `gog:slug:<slug>`, `letterboxd:<code-or-slug>`,
 * `tmdb:movie:<id>`. Any other URL becomes `url:` followed by its host without `www.`, its port when
 * not the default, its path without trailing slashes, and its query without tracking parameters. The
 * fragment and any user name or password are dropped.
 *
 * GOG URLs carry only a slug, so `gog:product:<id>` keys come from GOG's own data, not from here.
 * IGDB URLs carry only a slug too, so `igdb:game:<id>` keys come from catalog entries (§5.5).
 */
export function normalizeUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  // The URL parser has already lower-cased the host and removed a default port.
  const host = parsed.hostname.replace(/\.$/, "").replace(/^www\./, "");
  const segments = parsed.pathname.split("/").filter((s) => s !== "");
  return serviceKey(host, segments) ?? genericKey(parsed, host);
}

/** Whether a key is a generic one, for a URL no known service claims. */
export function isGenericKey(key: string): boolean {
  return key.startsWith(GENERIC_KEY_PREFIX);
}

function serviceKey(
  host: string,
  segments: readonly string[],
): string | undefined {
  const [first, second, third] = segments;
  switch (host) {
    case "store.steampowered.com":
      return first === "app" && second !== undefined && DIGITS.test(second)
        ? `steam:app:${second}`
        : undefined;
    case "gog.com": {
      // `/game/<slug>` or `/<language>/game/<slug>`.
      const slug =
        first === "game"
          ? second
          : first !== undefined && GOG_LANGUAGE.test(first) && second === "game"
            ? third
            : undefined;
      return slug === undefined ? undefined : `gog:slug:${slug.toLowerCase()}`;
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
