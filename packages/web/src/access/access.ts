// How this page got in (SPEC §7.10, §12.7), and what a 401 means: the session, the server's cookie, has
// ended. All of it lasts as long as the page and is never stored.
import { SESSION_PATH, STEAM_ID64, type SessionResponse } from "@sortpile/core";

const UNAUTHORIZED = 401;

/** What a request that found the session ended says. */
export const SESSION_ENDED_MESSAGE = "Your session has ended. Sign in again.";

/** The server refused a request because the session has ended. Nothing failed, so nothing is kept. */
export class SessionEndedError extends Error {
  constructor() {
    super(SESSION_ENDED_MESSAGE);
    this.name = "SessionEndedError";
  }
}

let ended = false;
const listeners: (() => void)[] = [];

/** Calls `listener` once, when a request first finds the session ended. */
export function onSessionEnded(listener: () => void): void {
  listeners.push(listener);
}

/** Throws `SessionEndedError` for a 401, from any endpoint. */
export function throwIfEnded(response: Response): void {
  if (response.status !== UNAUTHORIZED) return;
  if (!ended) {
    ended = true;
    for (const listener of listeners) listener();
  }
  throw new SessionEndedError();
}

const OPEN: SessionResponse = { access: "open" };

/**
 * How the person got in (`GET /api/session`). A request that fails, or an answer that isn't one, counts
 * as `open`, so that the app shows nothing about signing in. Never rejects.
 */
export async function fetchAccess(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<SessionResponse> {
  try {
    const response = await fetchFn(SESSION_PATH);
    throwIfEnded(response);
    if (!response.ok) return OPEN;
    const body = (await response.json()) as {
      access?: unknown;
      steamId?: unknown;
    };
    if (body.access === "password") return { access: "password" };
    if (
      body.access === "steam" &&
      typeof body.steamId === "string" &&
      STEAM_ID64.test(body.steamId)
    )
      return { access: "steam", steamId: body.steamId };
    return OPEN;
  } catch {
    return OPEN;
  }
}
