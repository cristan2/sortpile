// Server settings that the Vite config shares. Importing this module starts nothing.
import { STEAM_ID64 } from "@sortpile/core";
import type { Env } from "./env.ts";

/** The port when `PORT` is not set. */
export const DEFAULT_PORT = 8080;

const MAX_PORT = 65535;

/** The server's port: `PORT`, or the default when it is unset. Throws on any other value that isn't a port number. */
export function portFrom(env: Env): number {
  const value = env["PORT"];
  if (value === undefined) return DEFAULT_PORT;
  const port = /^\d+$/.test(value) ? Number(value) : 0;
  if (port < 1 || port > MAX_PORT) {
    throw new RangeError(
      `PORT must be a whole number from 1 to ${MAX_PORT}, not "${value}"`,
    );
  }
  return port;
}

/** Whether the server runs deployed: `NODE_ENV` is `production`, as the Dockerfile sets it. */
export function isProduction(env: Env): boolean {
  return env["NODE_ENV"] === "production";
}

/** The key that signs the sessions' cookies (§12.7). Set, access control is on. */
export const SESSION_SECRET_NAME = "SORTPILE_SESSION_SECRET";
/** The one password shared by everyone without a Steam account (§12.7). */
export const PASSWORD_NAME = "SORTPILE_PASSWORD";
const ORIGIN_NAME = "SORTPILE_ORIGIN";
const STEAM_SIGN_IN_NAME = "SORTPILE_STEAM_SIGN_IN";
const BLOCKED_STEAM_IDS_NAME = "SORTPILE_BLOCKED_STEAM_IDS";

/** The shortest session secret taken, in characters: one that can't be guessed from a cookie it signed. */
export const MIN_SESSION_SECRET_LENGTH = 32;

/** Who may use the server, and how they sign in (§12.7). */
export interface AccessSettings {
  readonly sessionSecret: string;
  /** The address people open, such as `https://sortpile.example`: scheme, host and port, no path. */
  readonly origin: string;
  readonly steamSignIn: boolean;
  /** Missing, the password is no way in. */
  readonly password?: string;
  /** The steamID64s refused on every request. */
  readonly blockedSteamIds: ReadonlySet<string>;
}

/** A variable's value exactly as it is, or undefined when it is missing or blank. */
function setting(env: Env, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value.trim() === "" ? undefined : value;
}

/**
 * The settings of access control, or undefined when it is off and everything is open. It throws on a
 * setting that is wrong, and in production on a missing one, so that a forgotten secret stops the server
 * instead of leaving the app open. A message names its variable and never holds a value.
 */
export function accessFrom(env: Env): AccessSettings | undefined {
  const steamSignIn = steamSignInFrom(env);
  const blockedSteamIds = blockedSteamIdsFrom(env);
  const password = setting(env, PASSWORD_NAME);
  const sessionSecret = setting(env, SESSION_SECRET_NAME);
  if (sessionSecret === undefined) {
    if (isProduction(env))
      throw new Error(`${SESSION_SECRET_NAME} must be set in production`);
    if (password !== undefined)
      throw new Error(
        `${PASSWORD_NAME} is set without ${SESSION_SECRET_NAME}, so nothing would ask for it: set both or neither`,
      );
    return undefined;
  }
  if (sessionSecret.trim().length < MIN_SESSION_SECRET_LENGTH)
    throw new Error(
      `${SESSION_SECRET_NAME} must have at least ${MIN_SESSION_SECRET_LENGTH} characters`,
    );
  if (!steamSignIn && password === undefined)
    throw new Error(
      `Nobody could sign in: set ${PASSWORD_NAME}, or ${STEAM_SIGN_IN_NAME} to "on"`,
    );
  return {
    sessionSecret,
    origin: originFrom(env),
    steamSignIn,
    ...(password !== undefined && { password }),
    blockedSteamIds,
  };
}

/** Off unless it says `on`, so that a forgotten setting closes the app rather than opening it. */
function steamSignInFrom(env: Env): boolean {
  const value = setting(env, STEAM_SIGN_IN_NAME) ?? "off";
  if (value !== "on" && value !== "off")
    throw new Error(`${STEAM_SIGN_IN_NAME} must be "on" or "off"`);
  return value === "on";
}

/** An id that isn't one stops the start: it would otherwise block nobody, unnoticed. */
function blockedSteamIdsFrom(env: Env): ReadonlySet<string> {
  const ids = (setting(env, BLOCKED_STEAM_IDS_NAME) ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  if (!ids.every((id) => STEAM_ID64.test(id)))
    throw new Error(
      `${BLOCKED_STEAM_IDS_NAME} must hold steamID64s of 17 digits, separated by commas`,
    );
  return new Set(ids);
}

function originFrom(env: Env): string {
  const value = setting(env, ORIGIN_NAME);
  if (value === undefined)
    throw new Error(`${ORIGIN_NAME} must be set with ${SESSION_SECRET_NAME}`);
  const url = URL.parse(value);
  if (
    url === null ||
    !/^https?:$/.test(url.protocol) ||
    url.href !== `${url.origin}/`
  )
    throw new Error(
      `${ORIGIN_NAME} must be an http or https address with no path, such as https://sortpile.example`,
    );
  // With `http` the session's cookie would not be `Secure`, and could cross the network in the clear.
  if (isProduction(env) && url.protocol !== "https:")
    throw new Error(`${ORIGIN_NAME} must be an https address in production`);
  return url.origin;
}
