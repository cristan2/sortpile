/** What the calls to Dropbox share: the app, the time limits and the errors (SPEC §17, ADR 0008). */

/**
 * Names sortpile to Dropbox. It is public, as any OAuth client id is: the sign-in uses PKCE and no app
 * secret, so there is nothing here to protect (ADR 0008).
 */
export const DROPBOX_APP_KEY = "bpvakwkj98wo7j3";

/** How long a small request to Dropbox may take (default), §17.2.7. */
export const DROPBOX_TIMEOUT_MS = 15_000;
/** How long an upload or a download of the synced copy may take (default), §17.2.7. */
export const DROPBOX_TRANSFER_TIMEOUT_MS = 60_000;

export type FetchFn = typeof fetch;

/** Something Dropbox did, or didn't do. The message is for the user, and never holds a token or a code. */
export class DropboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DropboxError";
  }
}

/** Dropbox no longer takes this browser's token: the user must link again (§17.6). */
export class RefusedTokenError extends DropboxError {
  constructor() {
    super("Dropbox no longer lets sortpile in");
    this.name = "RefusedTokenError";
  }
}

/** An answer read to its end, so that the time limit covers the body too. */
export interface Answer {
  readonly status: number;
  readonly text: string;
  readonly headers: Headers;
}

/** Posts to Dropbox. Rejects with a `DropboxError` when no answer comes in time. */
export async function post(
  fetchFn: FetchFn,
  url: string,
  init: Pick<RequestInit, "headers" | "body">,
  timeoutMs: number = DROPBOX_TIMEOUT_MS,
): Promise<Answer> {
  try {
    const response = await fetchFn(url, {
      ...init,
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const { status, headers } = response;
    return { status, headers, text: await response.text() };
  } catch {
    // The browser's own reason ("Failed to fetch") says nothing more.
    throw new DropboxError("Dropbox could not be reached");
  }
}

/** The fields of a JSON object, or none for anything else. */
export function fieldsOf(text: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text ?? "");
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const TOO_MANY_REQUESTS = 429;

/** The error of an answer that no caller expects. */
export function unexpected({ status, text }: Answer): DropboxError {
  if (status === TOO_MANY_REQUESTS) return new DropboxError("Dropbox is busy");
  if (String(fieldsOf(text)["error_summary"]).includes("insufficient_space"))
    return new DropboxError("your Dropbox is full");
  return new DropboxError(`Dropbox answered with the error ${status}`);
}
