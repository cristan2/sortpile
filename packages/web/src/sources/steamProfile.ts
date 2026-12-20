// What the Steam Sources share (§6): the profile field, resolving it to a steamID64 through the
// sortpile server, the suggested name, and reading the server's JSON answers.
import {
  STEAM_ID64,
  STEAM_RESOLVE_PATH,
  type Source,
  type SteamResolveResponse,
} from "@sortpile/core";
import { throwIfEnded } from "../access/access.ts";
import type { ResolvedConfig, SourceField } from "./adapter.ts";

/** The config key of the resolved steamID64. The dialog shows it in the profile field when editing. */
export const STEAM_ID_KEY = "steamId";

export const STEAM_PROFILE_FIELD: SourceField = {
  key: STEAM_ID_KEY,
  label: "Steam profile",
  placeholder: "steamID64, profile URL or custom URL name",
};

/** A Steam Source's name (§6): `prefix`, then the persona name or steamID64 when known. */
export function steamSourceName(prefix: string, who?: string): string {
  return who === undefined || who === "" ? prefix : `${prefix}: ${who}`;
}

/** The name suggested before resolving: after the steamID64 only once the field holds one. */
export function defaultSteamName(
  prefix: string,
  config: Source["config"],
): string {
  const steamId = config[STEAM_ID_KEY]?.trim() ?? "";
  return steamSourceName(
    prefix,
    STEAM_ID64.test(steamId) ? steamId : undefined,
  );
}

/** Resolves the profile as typed to the config to store (its steamID64) and the name to suggest. */
export async function resolveSteamProfile(
  fetchFn: typeof fetch,
  prefix: string,
  config: Source["config"],
): Promise<ResolvedConfig> {
  const resolved = await getJson<SteamResolveResponse>(
    fetchFn,
    STEAM_RESOLVE_PATH,
    { profile: config[STEAM_ID_KEY] ?? "" },
  );
  return {
    config: { [STEAM_ID_KEY]: resolved.steamId },
    name: steamSourceName(prefix, resolved.personaName ?? resolved.steamId),
  };
}

/**
 * GETs a sortpile server endpoint as JSON, or rejects with the server's own message, and with a
 * `SessionEndedError` for a 401.
 */
export async function getJson<T>(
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
  throwIfEnded(response);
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
