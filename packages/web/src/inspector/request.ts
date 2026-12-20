// The Inspector's one call to the server (SPEC §16.2), and where its token is kept (§16.1).
import {
  DEBUG_TOKEN_HEADER,
  INSPECT_PATH,
  type InspectRequest,
  type Inspection,
} from "@sortpile/core";
import { SESSION_ENDED_MESSAGE, throwIfEnded } from "../access/access.ts";

/** Where a token typed in the panel is kept: this tab only, never Settings or a Backup. */
export const TOKEN_STORAGE_KEY = "sortpile.debugToken";

export function loadToken(): string | undefined {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveToken(token: string | undefined): void {
  try {
    if (token === undefined) sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    else sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Storage is off: the token lasts until the reload.
  }
}

export const DEBUG_OFF_MESSAGE = "Debug mode is off on this server";

export type InspectOutcome =
  | { readonly inspection: Inspection }
  | {
      readonly problem: string;
      /** Set for a 404: debug mode is off, or the token is wrong; the server answers the two alike. */
      readonly off?: true;
    };

/** Asks for one inspection. Never throws, and never puts the token in a message. */
export async function requestInspection(
  token: string,
  request: InspectRequest,
  signal: AbortSignal,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<InspectOutcome> {
  let response: Response;
  try {
    response = await fetchFn(INSPECT_PATH, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [DEBUG_TOKEN_HEADER]: token,
      },
      body: JSON.stringify(request),
      signal,
    });
  } catch {
    // Not the error's own words: a browser may quote a refused header value, which is the token.
    return { problem: "The server couldn't be reached." };
  }
  try {
    throwIfEnded(response);
  } catch {
    return { problem: SESSION_ENDED_MESSAGE };
  }
  if (response.status === 404) return { problem: DEBUG_OFF_MESSAGE, off: true };
  const body: unknown = await response.json().catch(() => undefined);
  const fields = (
    typeof body === "object" && body !== null ? body : {}
  ) as Record<string, unknown>;
  if (!response.ok) {
    return {
      problem:
        typeof fields["error"] === "string"
          ? fields["error"]
          : `The server answered HTTP ${response.status}.`,
    };
  }
  const shaped = ["summary", "result", "metadata", "routing", "requests"].every(
    (name) => typeof fields[name] === "object" && fields[name] !== null,
  );
  return shaped
    ? { inspection: body as Inspection }
    : { problem: "The server's answer wasn't an inspection." };
}
