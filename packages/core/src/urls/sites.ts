// The names of the sites sortpile knows (§5.2), as a Card's site label shows them (§7.3).
import { isHttpProtocol, siteOfHost } from "./http.ts";

/** One name per known service, so the same site never reads two ways. */
export const SITE_NAMES = {
  steam: "Steam",
  gog: "GOG",
  letterboxd: "Letterboxd",
  tmdb: "TMDB",
  igdb: "IGDB",
  openlibrary: "Open Library",
  goodreads: "Goodreads",
  imdb: "IMDb",
} as const;

type KnownSite = keyof typeof SITE_NAMES;

/**
 * The hosts of the services with keys in §5.2, as `siteOfHost` gives them. Matched by host rather than by
 * key, so a service's pages that have no key (a Letterboxd profile, any IGDB page) still read its name.
 */
const SERVICE_HOSTS: Readonly<Record<string, KnownSite>> = {
  "store.steampowered.com": "steam",
  "gog.com": "gog",
  "letterboxd.com": "letterboxd",
  "boxd.it": "letterboxd",
  "themoviedb.org": "tmdb",
  "igdb.com": "igdb",
  "openlibrary.org": "openlibrary",
  "goodreads.com": "goodreads",
  "imdb.com": "imdb",
  "m.imdb.com": "imdb",
};

/**
 * The name of the site a URL belongs to: a known service's name (§5.2), otherwise its host without
 * `www.`. Undefined for anything that isn't an `http(s)` URL.
 */
export function siteNameOfUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return undefined;
  }
  if (!isHttpProtocol(parsed.protocol)) return undefined;
  const host = siteOfHost(parsed.hostname);
  const service = Object.hasOwn(SERVICE_HOSTS, host)
    ? SERVICE_HOSTS[host]
    : undefined;
  return service === undefined ? host : SITE_NAMES[service];
}
