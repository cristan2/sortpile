// Making and deleting Share links on the server (SPEC §13.3). Neither is ever given a link's key.
import {
  DELETE_TOKEN_HEADER,
  SHARES_PATH,
  type NewShareRequest,
  type NewShareResponse,
} from "@sortpile/core";
import { throwIfEnded } from "../access/access.ts";
import { ShareTooLargeError } from "./encryption.ts";

/** How long a request may take *(default)*: enough to upload the largest copy on a slow connection. */
export const SHARE_REQUEST_TIMEOUT_MS = 60_000;

const TOO_LARGE = 413;
/** The answers whose message is for the user: too many links, and no room for one more (§13.3.6). */
const REFUSED = [429, 507];

/** A link could not be made or deleted. Its message is for the user. */
export class ShareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShareError";
  }
}

async function ask(
  path: string,
  init: RequestInit,
  fetchFn: typeof fetch,
): Promise<Response> {
  try {
    return await fetchFn(path, {
      ...init,
      signal: AbortSignal.timeout(SHARE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ShareError(
      "The sortpile server can’t be reached right now. Check your connection and try again.",
    );
  }
}

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Stores an encrypted copy. It rejects with a `SessionEndedError`, a `ShareTooLargeError`, or a `ShareError`
 * for any other reason.
 */
export async function postShare(
  request: NewShareRequest,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<NewShareResponse> {
  const response = await ask(
    SHARES_PATH,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    },
    fetchFn,
  );
  throwIfEnded(response);
  if (response.status === TOO_LARGE) throw new ShareTooLargeError();
  const { id, expiresAt, error } = await jsonOf(response);
  if (REFUSED.includes(response.status) && typeof error === "string")
    throw new ShareError(error);
  if (
    !response.ok ||
    typeof id !== "string" ||
    typeof expiresAt !== "number" ||
    !Number.isFinite(expiresAt)
  )
    throw new ShareError(
      "The server could not make the link. Try again later.",
    );
  return { id, expiresAt };
}

/** Deletes a link, or finds it already gone. Rejects with a `ShareError`. */
export async function deleteShare(
  { id, deleteToken }: { readonly id: string; readonly deleteToken: string },
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<void> {
  const response = await ask(
    `${SHARES_PATH}/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { [DELETE_TOKEN_HEADER]: deleteToken },
      // The token is the proof, so the session has no use here (§13.3.3).
      credentials: "omit",
    },
    fetchFn,
  );
  if (!response.ok)
    throw new ShareError(
      "The server could not delete the link. Try again later.",
    );
}
