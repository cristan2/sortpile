// Opening a Share link (SPEC §13.4): its copy is fetched, then decrypted and checked here in the browser.
import {
  SHARE_PAGE_PATH,
  SHARES_PATH,
  type SharedCopy,
  type ShareResponse,
  type Timestamp,
} from "@sortpile/core";
import { decryptCopy } from "./encryption.ts";

/** What a Share link opened, or why it didn't (§13.4.4). */
export type OpenedShare =
  | {
      readonly status: "open";
      readonly copy: SharedCopy;
      readonly createdAt: Timestamp;
      readonly expiresAt: Timestamp;
    }
  /** It ended, was deleted, never was, has no key, or can't be decrypted: all the same to the viewer. */
  | { readonly status: "gone" }
  /** The server can't be reached or can't answer now, so the link may still work. */
  | { readonly status: "unreachable" };

const GONE: OpenedShare = { status: "gone" };
const UNREACHABLE: OpenedShare = { status: "unreachable" };
const NOT_FOUND = 404;

const LINK_PATH = new RegExp(`^${SHARE_PAGE_PATH}/([\\w-]+)/?$`);

/** Checks the server's answer, since something between it and the browser may answer in its place. */
function isShareResponse(body: unknown): body is ShareResponse {
  if (typeof body !== "object" || body === null) return false;
  const { encryptedCopy, createdAt, expiresAt } = body as Record<
    string,
    unknown
  >;
  return (
    typeof encryptedCopy === "string" &&
    Number.isFinite(createdAt) &&
    Number.isFinite(expiresAt)
  );
}

/**
 * Opens the link at an address. The key, after `#`, goes only to `decryptCopy`: in no request, log or error
 * (§13.2.2). Never rejects.
 */
export async function openShare(
  { pathname, hash }: Pick<Location, "pathname" | "hash">,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<OpenedShare> {
  const id = LINK_PATH.exec(pathname)?.[1];
  const key = hash.slice(1);
  if (id === undefined || key === "") return GONE;
  let body: unknown;
  try {
    // The endpoint is open to everyone, so the session's cookie, if the viewer has one, has no use here.
    const response = await fetchFn(`${SHARES_PATH}/${id}`, {
      credentials: "omit",
    });
    if (response.status === NOT_FOUND) return GONE;
    if (!response.ok) return UNREACHABLE;
    body = await response.json();
  } catch {
    return UNREACHABLE;
  }
  if (!isShareResponse(body)) return UNREACHABLE;
  const { encryptedCopy, createdAt, expiresAt } = body;
  try {
    const copy = await decryptCopy({ encryptedCopy, key });
    return { status: "open", copy, createdAt, expiresAt };
  } catch {
    return GONE;
  }
}
