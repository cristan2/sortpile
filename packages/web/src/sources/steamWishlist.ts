import {
  STEAM_WISHLIST_PATH,
  steamAppUrl,
  wishlistOrder,
  type SourceRow,
  type SteamWishlistResponse,
} from "@sortpile/core";
import { REFRESHES_BY_FETCH, type SourceAdapter } from "./adapter.ts";
import {
  defaultSteamName,
  getJson,
  resolveSteamProfile,
  STEAM_ID_KEY,
  STEAM_PROFILE_FIELD,
  steamSourceName,
} from "./steamProfile.ts";

const NAME_PREFIX = "Steam wishlist";

/** The name suggested for a wishlist (§6): after its persona name when known, else its steamID64. */
export function wishlistName(who?: string): string {
  return steamSourceName(NAME_PREFIX, who);
}

/** The rows of a wishlist (§6): store pages in wishlist order, ranked by position from 1. */
export function wishlistRows(response: SteamWishlistResponse): SourceRow[] {
  return wishlistOrder(response.items).map((item, index) => ({
    targetUrl: steamAppUrl(item.appid),
    rank: index + 1,
    ...(item.addedAt === undefined ? {} : { addedToSourceAt: item.addedAt }),
  }));
}

/** The `steam-wishlist` Source (§6, T6). `fetchFn` is replaceable in tests. */
export function createSteamWishlistAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return {
    kind: "steam-wishlist",
    label: "Steam wishlist",
    about:
      "Copies the games on a public Steam wishlist, in the wishlist's order.",
    refreshes: REFRESHES_BY_FETCH,
    itemType: "game",
    fields: [STEAM_PROFILE_FIELD],
    defaultName: (config) => defaultSteamName(NAME_PREFIX, config),
    resolve: (config) => resolveSteamProfile(fetchFn, NAME_PREFIX, config),
    async fetch(config) {
      const steamId = config[STEAM_ID_KEY] ?? "";
      return wishlistRows(
        await getJson<SteamWishlistResponse>(fetchFn, STEAM_WISHLIST_PATH, {
          steamId,
        }),
      );
    },
  };
}

export const steamWishlistAdapter = createSteamWishlistAdapter();
