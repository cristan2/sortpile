import { displayName } from "../names.ts";

/**
 * What the app says once the Items a Pile shows were added to a List (§7.2): how many Cards, and how many
 * Duplicates of each other were left out. Placed Items aren't mentioned, as they were never counted.
 */
export function addedText(
  count: number,
  listTitle: string,
  duplicates: number,
): string {
  const added = `Added ${count} ${count === 1 ? "Item" : "Items"} to ${displayName(listTitle)}.`;
  if (duplicates === 0) return added;
  return duplicates === 1
    ? `${added} 1 Duplicate was left out.`
    : `${added} ${duplicates} Duplicates were left out.`;
}
