// The Steam wishlist Source (SPEC §6, §12.2): resolving a profile to a steamID64, and reading its
// wishlist. Profile rules are ported from steam-wishlist-demos' `resolve_steam_id`; the wishlist's
// facts are in docs/measurements/T2.md.
import {
  STEAM_ID64,
  type SteamResolveResponse,
  type SteamWishlistEntry,
  type SteamWishlistResponse,
} from "@sortpile/core";
import { hasKey, requireKey, type Env } from "../env.ts";
import { STEAM_TIMEOUT_MS } from "../providers/steam/provider.ts";

/** Longest profile text accepted, in characters. A profile URL is far shorter. */
export const MAX_PROFILE_LENGTH = 512;

const RESOLVE_VANITY_URL =
  "https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/";
const GET_PLAYER_SUMMARIES_URL =
  "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/";
const GET_WISHLIST_URL =
  "https://api.steampowered.com/IWishlistService/GetWishlist/v1";

/** A `/profiles/<steamID64>` URL, on the community site or the store's wishlist page. */
const PROFILE_URL =
  /steamcommunity\.com\/profiles\/(\d{17})|steampowered\.com\/wishlist\/profiles\/(\d{17})/i;
/** An `/id/<vanity name>` URL, on the community site or the store's wishlist page. */
const VANITY_URL =
  /steamcommunity\.com\/id\/([^/?#]+)|steampowered\.com\/wishlist\/id\/([^/?#]+)/i;

/** ResolveVanityURL's `success` for a name it found. */
const VANITY_FOUND = 1;
const MILLISECONDS_PER_SECOND = 1000;

/** HTTP statuses of the failures, for the endpoints. */
export const STATUS = {
  badRequest: 400,
  notFound: 404,
  badGateway: 502,
  unavailable: 503,
} as const;

/** A failure whose message the web app shows as is (§4.7): what went wrong and what to do. */
export class SteamSourceError extends Error {
  readonly status: (typeof STATUS)[keyof typeof STATUS];
  constructor(message: string, status: SteamSourceError["status"]) {
    super(message);
    this.name = "SteamSourceError";
    this.status = status;
  }
}

export interface SteamSources {
  resolve(profile: string): Promise<SteamResolveResponse>;
  wishlist(steamId: string): Promise<SteamWishlistResponse>;
}

export interface SteamSourcesOptions {
  /** Replaceable in tests, which replay recorded answers. */
  readonly fetch?: typeof fetch;
  /** Where `STEAM_API_KEY` is read, replaceable in tests. */
  readonly env?: Env;
}

/** How a profile text names its profile: a steamID64 already, or a vanity name to look up. */
export type ProfileText =
  { readonly steamId: string } | { readonly vanity: string };

/**
 * Reads a profile text without the network: a `/profiles/` URL or a raw steamID64 give the id; an
 * `/id/` URL or anything else is a vanity name. Throws on blank or overlong text.
 */
export function parseProfile(raw: string): ProfileText {
  const text = raw.trim();
  if (text === "")
    throw new SteamSourceError(
      "Enter a Steam profile: a steamID64, a profile URL or a custom URL name.",
      STATUS.badRequest,
    );
  if (text.length > MAX_PROFILE_LENGTH)
    throw new SteamSourceError(
      `A Steam profile is at most ${MAX_PROFILE_LENGTH} characters.`,
      STATUS.badRequest,
    );
  const profile = PROFILE_URL.exec(text);
  if (profile !== null)
    return { steamId: (profile[1] ?? profile[2]) as string };
  if (STEAM_ID64.test(text)) return { steamId: text };
  const vanity = VANITY_URL.exec(text);
  return {
    vanity: vanity === null ? text : ((vanity[1] ?? vanity[2]) as string),
  };
}

export function createSteamSources(
  options: SteamSourcesOptions = {},
): SteamSources {
  const fetchFn = options.fetch ?? fetch;
  const env = options.env ?? process.env;

  /** A GET to Steam. The URL may hold the key, so no message ever includes it or the fetch's error. */
  async function get(url: URL): Promise<Response> {
    try {
      return await fetchFn(url.href, {
        signal: AbortSignal.timeout(STEAM_TIMEOUT_MS),
      });
    } catch {
      throw new SteamSourceError(
        "Steam didn't answer. Try again later.",
        STATUS.badGateway,
      );
    }
  }

  async function getJson(url: URL): Promise<unknown> {
    const response = await get(url);
    if (!response.ok)
      throw new SteamSourceError(
        `Steam answered HTTP ${response.status}. Try again later.`,
        STATUS.badGateway,
      );
    try {
      return await response.json();
    } catch {
      throw new SteamSourceError(
        "Steam's answer wasn't JSON. Try again later.",
        STATUS.badGateway,
      );
    }
  }

  async function resolveVanity(vanity: string, raw: string): Promise<string> {
    if (!hasKey("STEAM_API_KEY", env))
      throw new SteamSourceError(
        "This server has no STEAM_API_KEY, so it can't look up custom profile names. " +
          "Enter the profile's steamID64 or its steamcommunity.com/profiles/ URL instead.",
        STATUS.unavailable,
      );
    const url = new URL(RESOLVE_VANITY_URL);
    url.searchParams.set("key", requireKey("STEAM_API_KEY", env));
    url.searchParams.set("vanityurl", vanity);
    const response = responseOf(await getJson(url));
    const steamId = response?.["steamid"];
    if (
      response?.["success"] !== VANITY_FOUND ||
      typeof steamId !== "string" ||
      !STEAM_ID64.test(steamId)
    )
      throw new SteamSourceError(
        `Steam has no profile called "${raw.trim()}". Check the name, or enter the profile's URL.`,
        STATUS.notFound,
      );
    return steamId;
  }

  /** The persona name, best effort: `undefined` without the key or on any failure. */
  async function personaName(steamId: string): Promise<string | undefined> {
    if (!hasKey("STEAM_API_KEY", env)) return undefined;
    const url = new URL(GET_PLAYER_SUMMARIES_URL);
    url.searchParams.set("key", requireKey("STEAM_API_KEY", env));
    url.searchParams.set("steamids", steamId);
    try {
      const players = responseOf(await getJson(url))?.["players"];
      if (!Array.isArray(players)) return undefined;
      const player = (
        players as { steamid?: unknown; personaname?: unknown }[]
      ).find((p) => p.steamid === steamId);
      const name = player?.personaname;
      return typeof name === "string" && name.trim() !== ""
        ? name.trim()
        : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    async resolve(raw) {
      const parsed = parseProfile(raw);
      const steamId =
        "steamId" in parsed
          ? parsed.steamId
          : await resolveVanity(parsed.vanity, raw);
      const name = await personaName(steamId);
      return name === undefined ? { steamId } : { steamId, personaName: name };
    },

    async wishlist(steamId) {
      if (!STEAM_ID64.test(steamId))
        throw new SteamSourceError(
          "A Steam wishlist needs a steamID64: 17 digits.",
          STATUS.badRequest,
        );
      const url = new URL(GET_WISHLIST_URL);
      url.searchParams.set("steamid", steamId);
      // A wishlist that can't be read answers HTTP 200 with `{"response":{}}` (T2).
      const items = responseOf(await getJson(url))?.["items"];
      const entries = Array.isArray(items) ? items.flatMap(toEntry) : [];
      if (entries.length === 0)
        throw new SteamSourceError(
          "Steam shows no games on this wishlist: it is private or empty. " +
            "To share it, set the profile's Game details to Public in Steam's privacy settings.",
          STATUS.notFound,
        );
      return { items: entries };
    },
  };
}

function toEntry(raw: unknown): SteamWishlistEntry[] {
  if (typeof raw !== "object" || raw === null) return [];
  const { appid, priority, date_added } = raw as Record<string, unknown>;
  if (typeof appid !== "number" || !Number.isSafeInteger(appid) || appid <= 0)
    return [];
  return [
    {
      appid,
      priority:
        typeof priority === "number" && Number.isFinite(priority)
          ? priority
          : 0,
      ...(typeof date_added === "number" && date_added > 0
        ? { addedAt: date_added * MILLISECONDS_PER_SECOND }
        : {}),
    },
  ];
}

/** The `response` object Steam's Web API wraps every answer in. */
function responseOf(body: unknown): Record<string, unknown> | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const response = (body as { response?: unknown }).response;
  return typeof response === "object" && response !== null
    ? (response as Record<string, unknown>)
    : undefined;
}
