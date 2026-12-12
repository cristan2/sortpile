import { itemTitle } from "../model/item.ts";
import type { Item, Sort } from "../model/types.ts";

/** Compares titles ignoring case, with numbers by value, so "Doom 2" comes before "Doom 10". */
const titleCollator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

/**
 * The Items in the order of a sort (§10.4). `null` is the Initial order, which is the order given.
 * Equal titles keep the order given, whichever the direction.
 */
export function sortItems(items: readonly Item[], sort: Sort): readonly Item[] {
  if (sort === null) return items;
  const sign = sort.direction === "asc" ? 1 : -1;
  const keyed = items.map((item, index) => ({
    item,
    index,
    title: itemTitle(item),
  }));
  keyed.sort(
    (a, b) =>
      sign * titleCollator.compare(a.title, b.title) || a.index - b.index,
  );
  return keyed.map((k) => k.item);
}
