import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

/**
 * `npm run dev:debug` (SPEC §16.1): `npm run dev` in debug mode. A random token, new on every run, goes
 * to the server as `SORTPILE_DEBUG_TOKEN`, which mounts `POST /api/inspect`, and to Vite as
 * `VITE_SORTPILE_DEBUG_TOKEN`, so the Inspector sends it without asking. The token is never printed.
 * Plain `npm run dev` stays as it is.
 */

/** Random bytes in the token: 256 bits. */
const TOKEN_BYTES = 32;

const token = randomBytes(TOKEN_BYTES).toString("base64url");
// One command line, through a shell: npm is a .cmd on Windows, which only a shell runs.
const child = spawn("npm run dev", {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    SORTPILE_DEBUG_TOKEN: token,
    VITE_SORTPILE_DEBUG_TOKEN: token,
  },
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === null ? 0 : 1);
});
