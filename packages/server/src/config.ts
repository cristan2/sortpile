// Server settings that the Vite config shares. Importing this module starts nothing.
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

/** The environment variable holding a deployed server's one shared password (§12.7). */
export const PASSWORD_NAME = "SORTPILE_PASSWORD";

/**
 * The shared password, or undefined when it is missing or blank and the server asks for none. In
 * production a missing one throws, so a forgotten secret stops the server instead of leaving the app
 * open. The message names the variable and never holds its value.
 */
export function passwordFrom(env: Env): string | undefined {
  const value = env[PASSWORD_NAME];
  if (value !== undefined && value.trim() !== "") return value;
  if (isProduction(env)) {
    throw new Error(`${PASSWORD_NAME} must be set in production`);
  }
  return undefined;
}
