// The shapes of the Steam Source endpoints (SPEC §12.2), shared by the web app and the server.
import type { Timestamp } from "../model/types.ts";

export const STEAM_RESOLVE_PATH = "/api/steam/resolve";
export const STEAM_WISHLIST_PATH = "/api/steam/wishlist";
export const STEAM_LIBRARY_PATH = "/api/steam/library";

/** A steamID64: 17 digits. */
export const STEAM_ID64 = /^\d{17}$/;

/** `GET /api/steam/resolve?profile=`. */
export interface SteamResolveResponse {
  readonly steamId: string;
  /** The profile's persona name, when the server has `STEAM_API_KEY` and Steam gave one. */
  readonly personaName?: string;
}

/** One game of a wishlist, in Steam's terms. */
export interface SteamWishlistEntry {
  readonly appid: number;
  /** The owner's ranking, from 1. `0` means unranked. */
  readonly priority: number;
  /** When the game was added to the wishlist. */
  readonly addedAt?: Timestamp;
}

/** `GET /api/steam/wishlist?steamId=`, in the order Steam answered (appid order, docs/measurements/T2.md). */
export interface SteamWishlistResponse {
  readonly items: readonly SteamWishlistEntry[];
}

/** One game of a Steam library (the games a profile owns). */
export interface SteamLibraryEntry {
  readonly appid: number;
}

/** `GET /api/steam/library?steamId=`, in the order Steam answered (delivery order, §6). */
export interface SteamLibraryResponse {
  readonly items: readonly SteamLibraryEntry[];
}

/** What every `/api/*` endpoint but previews answers on failure: a message the web app shows as is. */
export interface ApiErrorResponse {
  readonly error: string;
}

/** The Target URL of a Steam app's store page. */
export function steamAppUrl(appid: number): string {
  return `https://store.steampowered.com/app/${appid}/`;
}

/**
 * Wishlist order (§6): by `priority`, then the unranked games (`priority` 0), oldest `addedAt` first.
 * Ties keep Steam's order. Returns a new array.
 */
export function wishlistOrder(
  items: readonly SteamWishlistEntry[],
): SteamWishlistEntry[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const unrankedA = a.item.priority <= 0;
      const unrankedB = b.item.priority <= 0;
      if (unrankedA !== unrankedB) return unrankedA ? 1 : -1;
      if (!unrankedA && a.item.priority !== b.item.priority)
        return a.item.priority - b.item.priority;
      if (unrankedA) {
        const addedA = a.item.addedAt ?? Number.POSITIVE_INFINITY;
        const addedB = b.item.addedAt ?? Number.POSITIVE_INFINITY;
        if (addedA !== addedB) return addedA < addedB ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}
