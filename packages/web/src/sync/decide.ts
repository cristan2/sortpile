import type { SyncPosition } from "@sortpile/core";

export type Decision = "nothing" | "upload" | "download" | "conflict";

/**
 * What a check does (§17.2.1), from what this browser has stored and the synced copy's revision (`null`
 * when there is none). A browser that has never synced, and finds a synced copy, is in conflict with it
 * (§17.1.3).
 */
export function decide(
  { changeCount, sync }: SyncPosition,
  revision: string | null,
): Decision {
  if (revision === null) return "upload";
  if (sync === null) return "conflict";
  const changedHere = changeCount !== sync.changeCount;
  const changedThere = revision !== sync.revision;
  if (changedHere && changedThere) return "conflict";
  if (changedHere) return "upload";
  return changedThere ? "download" : "nothing";
}
