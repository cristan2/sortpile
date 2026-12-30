// The Share links this browser made (SPEC §13.5.5): kept on this device in one `localStorage` key, with their
// keys and delete tokens, never in Settings, so no Backup, Export or synced copy carries them.
import type { Id, Timestamp } from "@sortpile/core";
import type { DeviceStorage } from "../deviceStorage.ts";

export const SHARE_LINKS_KEY = "sortpile.shareLinks";

export interface RememberedLink {
  readonly id: string;
  /** What decrypts its copy. It goes only in the link, never to the server (§13.2.2). */
  readonly key: string;
  readonly deleteToken: string;
  readonly boardId: Id;
  readonly createdAt: Timestamp;
  readonly expiresAt: Timestamp;
  /**
   * Its Board is gone, so it is to be deleted as soon as the server can be reached (§13.5.6). It is never
   * listed again, also when undo brings the Board back.
   */
  readonly deleting?: true;
}

function isRememberedLink(value: unknown): value is RememberedLink {
  if (typeof value !== "object" || value === null) return false;
  const link = value as Record<string, unknown>;
  return (
    ["id", "key", "deleteToken", "boardId"].every(
      (field) => typeof link[field] === "string",
    ) &&
    Number.isFinite(link["createdAt"]) &&
    Number.isFinite(link["expiresAt"])
  );
}

/** The stored links: whatever isn't one is left out. */
export function parseShareLinks(
  stored: string | null,
): readonly RememberedLink[] {
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter(isRememberedLink) : [];
  } catch {
    return [];
  }
}

export function loadShareLinks(
  device: DeviceStorage,
): readonly RememberedLink[] {
  try {
    return parseShareLinks(device.getItem(SHARE_LINKS_KEY));
  } catch {
    return [];
  }
}

/** Stores the links, and says whether it could: not when the storage is off or full. */
export function saveShareLinks(
  links: readonly RememberedLink[],
  device: DeviceStorage,
): boolean {
  try {
    if (links.length === 0) device.removeItem(SHARE_LINKS_KEY);
    else device.setItem(SHARE_LINKS_KEY, JSON.stringify(links));
    return true;
  } catch {
    return false;
  }
}
