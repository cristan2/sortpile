// The links the Inspector makes and shows (SPEC §16.3).
import {
  isHttpProtocol,
  openLibraryShelfUrl,
  type Source,
} from "@sortpile/core";
import { GOG_USER_KEY } from "../sources/gog.ts";
import { LETTERBOXD_CONFIG } from "../sources/letterboxd/export.ts";
import {
  OPEN_LIBRARY_SHELF_KEY,
  OPEN_LIBRARY_USER_KEY,
} from "../sources/openLibrary.ts";
import { STEAM_ID_KEY } from "../sources/steamProfile.ts";

/**
 * The URL when it is safe to make clickable, an http or https one. A page or a server answer holds
 * whatever its site wrote, `javascript:` URLs included, so no other becomes a link.
 */
export function safeHref(url: string): string | undefined {
  try {
    return isHttpProtocol(new URL(url).protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The profile link "Inspect Source" inspects for a Source the server fetches (§16.3.5); undefined for one
 * read from a file, or with no profile in its config.
 */
export function linkOfSource(
  source: Pick<Source, "kind" | "config">,
): string | undefined {
  const of = (key: string, link: (value: string) => string) => {
    const value = source.config[key]?.trim();
    return value ? link(encodeURIComponent(value)) : undefined;
  };
  switch (source.kind) {
    case "steam-wishlist":
    case "steam-library":
      return of(
        STEAM_ID_KEY,
        (id) => `https://steamcommunity.com/profiles/${id}`,
      );
    case "gog-wishlist":
    case "gog-library":
      return of(GOG_USER_KEY, (user) => `https://www.gog.com/u/${user}`);
    case "letterboxd-diary":
      return of(
        LETTERBOXD_CONFIG.username,
        (user) => `https://letterboxd.com/${user}/`,
      );
    case "openlibrary-shelf": {
      const user = source.config[OPEN_LIBRARY_USER_KEY];
      const shelf = source.config[OPEN_LIBRARY_SHELF_KEY];
      return user && shelf ? openLibraryShelfUrl(user, shelf) : undefined;
    }
    default:
      return undefined;
  }
}
