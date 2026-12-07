import { itemTitle } from "../model/item.ts";
import type { Card, Item } from "../model/types.ts";

/**
 * The text field of §10.1: whether the query occurs, ignoring case, in the Item's title or text, or the
 * Card's title override or note. A blank query matches everything.
 */
export function matchesText(card: Card, item: Item, query: string): boolean {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return true;
  return [itemTitle(item), item.text, card.titleOverride, card.note].some(
    (field) => field?.toLowerCase().includes(wanted) ?? false,
  );
}
