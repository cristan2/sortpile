import {
  STEAM_LIBRARY_PATH,
  steamAppUrl,
  type SourceRow,
  type SteamLibraryResponse,
} from "@sortpile/core";
import { REFRESHES_BY_FETCH, type SourceAdapter } from "./adapter.ts";
import {
  defaultSteamName,
  getJson,
  resolveSteamProfile,
  STEAM_ID_KEY,
  STEAM_PROFILE_FIELD,
} from "./steamProfile.ts";

const NAME_PREFIX = "Steam library";

/**
 * The rows of a library (§6): store pages in the order Steam delivered them. A library has no
 * ranking of its own, so the rows carry no rank and the Pile keeps delivery order (§4.2).
 */
export function libraryRows(response: SteamLibraryResponse): SourceRow[] {
  return response.items.map((item) => ({ targetUrl: steamAppUrl(item.appid) }));
}

/** The `steam-library` Source (§6, T7): the games a profile owns. `fetchFn` is replaceable in tests. */
export function createSteamLibraryAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return {
    kind: "steam-library",
    label: "Steam library",
    about:
      "Copies the games a Steam profile owns. Its game details must be public.",
    refreshes: REFRESHES_BY_FETCH,
    itemType: "game",
    fields: [STEAM_PROFILE_FIELD],
    defaultName: (config) => defaultSteamName(NAME_PREFIX, config),
    resolve: (config) => resolveSteamProfile(fetchFn, NAME_PREFIX, config),
    async fetch(config) {
      const steamId = config[STEAM_ID_KEY] ?? "";
      return libraryRows(
        await getJson<SteamLibraryResponse>(fetchFn, STEAM_LIBRARY_PATH, {
          steamId,
        }),
      );
    },
  };
}

export const steamLibraryAdapter = createSteamLibraryAdapter();
