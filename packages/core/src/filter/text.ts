import { itemTitle } from "../model/item.ts";
import type { Card, Item } from "../model/types.ts";

/** An Item's searchable text, in lower case. Items are never mutated, so a changed one is a new key. */
const itemFields = new WeakMap<Item, readonly string[]>();

function searchableFields(item: Item): readonly string[] {
  let fields = itemFields.get(item);
  if (fields === undefined) {
    fields = [itemTitle(item), item.text ?? ""].map((f) => f.toLowerCase());
    itemFields.set(item, fields);
  }
  return fields;
}

/**
 * The text field of §10.1: a test of whether the query occurs, ignoring case, in the Item's title or text,
 * or the Card's title override or note. A blank query matches everything. Make one per query, and run it
 * on every Card.
 */
export function textMatcher(
  query: string,
): (card: Card, item: Item) => boolean {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return () => true;
  const has = (field: string) => field.includes(wanted);
  return (card, item) =>
    searchableFields(item).some(has) ||
    [card.titleOverride, card.note].some(
      (field) => field !== undefined && has(field.toLowerCase()),
    );
}
