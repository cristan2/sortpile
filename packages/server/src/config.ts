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
