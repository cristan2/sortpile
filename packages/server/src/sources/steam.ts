// The Steam wishlist and library Sources (SPEC §6, §12.2): resolving a profile to a steamID64, and
// reading its wishlist or its library. Profile rules are ported from steam-wishlist-demos'
// `resolve_steam_id`; the wishlist's facts are in docs/measurements/T2.md.
import {
  STEAM_ID64,
  type SteamLibraryEntry,
  type SteamLibraryResponse,
  type SteamResolveResponse,
  type SteamWishlistEntry,
  type SteamWishlistResponse,
} from "@sortpile/core";
import { hasKey, requireKey, type Env } from "../env.ts";
import { STEAM_TIMEOUT_MS } from "../providers/steam/provider.ts";
import { recordingSourceFetch } from "../inspect/source-fetch.ts";
import { SourceError, STATUS } from "./errors.ts";

/** Longest profile text accepted, in characters. A profile URL is far shorter. */
export const MAX_PROFILE_LENGTH = 512;

const RESOLVE_VANITY_URL =
  "https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/";
const GET_PLAYER_SUMMARIES_URL =
  "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/";
const GET_WISHLIST_URL =
  "https://api.steampowered.com/IWishlistService/GetWishlist/v1";
const GET_OWNED_GAMES_URL =
  "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/";

/** The environment variable that holds the Steam Web API key (never its value). */
const KEY_NAME = "STEAM_API_KEY";

/** The statuses Steam answers a missing, wrong or revoked key with. */
const KEY_REFUSED = new Set([401, 403]);

/** A `/profiles/<steamID64>` URL, on the community site or the store's wishlist page. */
const PROFILE_URL =
  /steamcommunity\.com\/profiles\/(\d{17})|steampowered\.com\/wishlist\/profiles\/(\d{17})/i;
/** An `/id/<vanity name>` URL, on the community site or the store's wishlist page. */
const VANITY_URL =
  /steamcommunity\.com\/id\/([^/?#]+)|steampowered\.com\/wishlist\/id\/([^/?#]+)/i;

/** The header with Steam's own result code (an EResult), which HTTP 200 answers carry too. */
const ERESULT_HEADER = "x-eresult";
/** The EResult of a request Steam carried out. A wishlist it won't show has 15 (T2). */
const ERESULT_OK = "1";
/** ResolveVanityURL's `success` for a name it found. */
const VANITY_FOUND = 1;
const MILLISECONDS_PER_SECOND = 1000;

export { STATUS };

/** A failure of a Steam Source, whose message the web app shows as is (§4.7). */
export class SteamSourceError extends SourceError {
  constructor(message: string, status: SourceError["status"]) {
    super(message, status);
    this.name = "SteamSourceError";
  }
}

export interface SteamSources {
  resolve(profile: string): Promise<SteamResolveResponse>;
  wishlist(steamId: string): Promise<SteamWishlistResponse>;
  library(steamId: string): Promise<SteamLibraryResponse>;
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
  const fetchFn = recordingSourceFetch(options.fetch ?? fetch);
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
    return (await getAnswer(url)).body;
  }

  /** A GET to Steam answered in JSON, and whether Steam's own result code says it was carried out. */
  async function getAnswer(url: URL): Promise<{ body: unknown; ok: boolean }> {
    const response = await get(url);
    if (url.searchParams.has("key") && KEY_REFUSED.has(response.status))
      throw new SteamSourceError(
        `Steam refused this server's ${KEY_NAME}. The server's owner should check the key.`,
        STATUS.unavailable,
      );
    if (!response.ok)
      throw new SteamSourceError(
        `Steam answered HTTP ${response.status}. Try again later.`,
        STATUS.badGateway,
      );
    try {
      return {
        body: await response.json(),
        ok: response.headers.get(ERESULT_HEADER) === ERESULT_OK,
      };
    } catch {
      throw new SteamSourceError(
        "Steam's answer wasn't JSON. Try again later.",
        STATUS.badGateway,
      );
    }
  }

  /** `base` with the key in its query, or a 503 with `missing` when the server has no key. */
  function keyedUrl(base: string, missing: string): URL {
    if (!hasKey(KEY_NAME, env))
      throw new SteamSourceError(missing, STATUS.unavailable);
    const url = new URL(base);
    url.searchParams.set("key", requireKey(KEY_NAME, env));
    return url;
  }

  async function resolveVanity(vanity: string, raw: string): Promise<string> {
    const url = keyedUrl(
      RESOLVE_VANITY_URL,
      `This server has no ${KEY_NAME}, so it can't look up custom profile names. ` +
        "Enter the profile's steamID64 or its steamcommunity.com/profiles/ URL instead.",
    );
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
    if (!hasKey(KEY_NAME, env)) return undefined;
    const url = new URL(GET_PLAYER_SUMMARIES_URL);
    url.searchParams.set("key", requireKey(KEY_NAME, env));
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
      requireSteamId(steamId, "wishlist");
      const url = new URL(GET_WISHLIST_URL);
      url.searchParams.set("steamid", steamId);
      const { body, ok } = await getAnswer(url);
      const response = responseOf(body);
      const items = response?.["items"];
      const entries = Array.isArray(items) ? items.flatMap(toEntry) : [];
      // Games, but none with a usable appid: Steam's answer is broken, not the wishlist empty.
      if (entries.length === 0 && items !== undefined && !isEmptyList(items))
        throw new SteamSourceError(
          "Steam's answer listed games without usable appids. Try again later.",
          STATUS.badGateway,
        );
      // A wishlist that can't be read answers HTTP 200 with `{"response":{}}` too (T2), so only Steam's
      // own OK makes it an empty one: a refresh with no rows takes every Item out of the Pile (§4). For
      // the same reason, an answer that holds anything else instead of `items` isn't an empty one.
      const isEmpty = ok && (isEmptyList(items) || isEmptyObject(response));
      if (entries.length === 0 && !isEmpty)
        throw new SteamSourceError(
          "Steam shows no games on this wishlist: it is private or empty. " +
            "To share it, set the profile's Game details to Public in Steam's privacy settings.",
          STATUS.notFound,
        );
      return { items: entries };
    },

    async library(steamId) {
      requireSteamId(steamId, "library");
      const url = keyedUrl(
        GET_OWNED_GAMES_URL,
        `This server has no ${KEY_NAME}, so it can't read Steam libraries. ` +
          "A Steam wishlist works without it.",
      );
      url.searchParams.set("steamid", steamId);
      // Includes the games the owner played free (Steam's own "include_played_free_games"), which
      // the profile's games page shows too.
      url.searchParams.set("include_played_free_games", "1");
      url.searchParams.set("include_appinfo", "1");
      // Private game details answer HTTP 200 with `{"response":{}}`, like an unreadable wishlist.
      const games = responseOf(await getJson(url))?.["games"];
      const entries = Array.isArray(games) ? games.flatMap(toLibraryEntry) : [];
      // Games, but none with a usable appid: Steam's answer is broken, not the profile private.
      if (entries.length === 0 && Array.isArray(games) && games.length > 0)
        throw new SteamSourceError(
          "Steam's answer listed games without usable appids. Try again later.",
          STATUS.badGateway,
        );
      if (entries.length === 0)
        throw new SteamSourceError(
          "Steam shows no games in this library: its game details are private, or it has none. " +
            "To share them, set the profile's Game details to Public in Steam's privacy settings.",
          STATUS.notFound,
        );
      return { items: entries };
    },
  };
}

/** Refuses anything but a steamID64, before any call to Steam. */
function requireSteamId(steamId: string, what: "wishlist" | "library"): void {
  if (!STEAM_ID64.test(steamId))
    throw new SteamSourceError(
      `A Steam ${what} needs a steamID64: 17 digits.`,
      STATUS.badRequest,
    );
}

/** A positive whole appid, or `undefined`. */
function appidOf(raw: unknown): number | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { appid } = raw as Record<string, unknown>;
  return typeof appid === "number" && Number.isSafeInteger(appid) && appid > 0
    ? appid
    : undefined;
}

function toLibraryEntry(raw: unknown): SteamLibraryEntry[] {
  const appid = appidOf(raw);
  return appid === undefined ? [] : [{ appid }];
}

function toEntry(raw: unknown): SteamWishlistEntry[] {
  const appid = appidOf(raw);
  if (appid === undefined) return [];
  const { priority, date_added } = raw as Record<string, unknown>;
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

function isEmptyList(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

/** Whether `value` is `{}`: an object, not a list, that holds nothing. */
function isEmptyObject(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0
  );
}

/** The `response` object Steam's Web API wraps every answer in. */
function responseOf(body: unknown): Record<string, unknown> | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const response = (body as { response?: unknown }).response;
  return typeof response === "object" && response !== null
    ? (response as Record<string, unknown>)
    : undefined;
}
