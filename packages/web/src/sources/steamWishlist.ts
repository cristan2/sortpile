import {
  STEAM_ID64,
  STEAM_RESOLVE_PATH,
  STEAM_WISHLIST_PATH,
  steamAppUrl,
  wishlistOrder,
  type SourceRow,
  type SteamResolveResponse,
  type SteamWishlistResponse,
} from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";

/** The config key of the resolved steamID64. The dialog shows it in the profile field when editing. */
export const STEAM_ID_KEY = "steamId";

const NAME_PREFIX = "Steam wishlist";

/** The name suggested for a wishlist (§6): after its persona name when known, else its steamID64. */
export function wishlistName(who?: string): string {
  return who === undefined || who === ""
    ? NAME_PREFIX
    : `${NAME_PREFIX}: ${who}`;
}

/** GETs a sortpile server endpoint as JSON, or rejects with the server's own message. */
async function getJson<T>(
  fetchFn: typeof fetch,
  path: string,
  query: Record<string, string>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetchFn(`${path}?${new URLSearchParams(query)}`);
  } catch {
    throw new Error("The sortpile server didn't answer. Try again later.");
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null
        ? (body as { error?: unknown }).error
        : undefined;
    throw new Error(
      typeof message === "string" && message !== ""
        ? message
        : `The sortpile server answered HTTP ${response.status}. Try again later.`,
    );
  }
  if (body === undefined)
    throw new Error(
      "The sortpile server's answer wasn't JSON. Try again later.",
    );
  return body as T;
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
    itemType: "game",
    fields: [
      {
        key: STEAM_ID_KEY,
        label: "Steam profile",
        placeholder: "steamID64, profile URL or custom URL name",
      },
    ],
    defaultName(config) {
      const steamId = config[STEAM_ID_KEY]?.trim() ?? "";
      return wishlistName(STEAM_ID64.test(steamId) ? steamId : undefined);
    },
    async resolve(config) {
      const resolved = await getJson<SteamResolveResponse>(
        fetchFn,
        STEAM_RESOLVE_PATH,
        { profile: config[STEAM_ID_KEY] ?? "" },
      );
      return {
        config: { [STEAM_ID_KEY]: resolved.steamId },
        name: wishlistName(resolved.personaName ?? resolved.steamId),
      };
    },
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
