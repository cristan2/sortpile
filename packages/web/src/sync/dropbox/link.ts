import { fieldsOf } from "./http.ts";

/**
 * This browser's link to Dropbox, in one `localStorage` key: never in Settings or the database, so no
 * Backup and no synced copy carries it. Every tab reads it there, and hears when another changes it.
 */
export const LINK_KEY = "sortpile.dropbox";

/** `refused` is a link whose token Dropbox no longer takes: Sync is stopped until the user links again. */
export type Link =
  | { readonly kind: "none" }
  | { readonly kind: "refused" }
  | { readonly kind: "linked"; readonly refreshToken: string };

type TextStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readLink(storage: TextStorage = localStorage): Link {
  let stored: string | null;
  try {
    stored = storage.getItem(LINK_KEY);
  } catch {
    return { kind: "none" }; // Storage is off.
  }
  const { refreshToken, refused } = fieldsOf(stored);
  if (typeof refreshToken === "string") return { kind: "linked", refreshToken };
  return { kind: refused === true ? "refused" : "none" };
}

/** Throws when the browser's storage is off or full. */
export function saveLink(
  refreshToken: string,
  storage: TextStorage = localStorage,
): void {
  storage.setItem(LINK_KEY, JSON.stringify({ refreshToken }));
}

export function forgetLink(storage: TextStorage = localStorage): void {
  storage.removeItem(LINK_KEY);
}

/** Drops a token that Dropbox refused, unless another tab has linked again since. */
export function refuseLink(
  refreshToken: string,
  storage: TextStorage = localStorage,
): void {
  const link = readLink(storage);
  if (link.kind === "linked" && link.refreshToken === refreshToken)
    storage.setItem(LINK_KEY, JSON.stringify({ refused: true }));
}
