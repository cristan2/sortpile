import { shownPreview } from "../model/item.ts";
import { discountPercent, shownPrice } from "../model/price.ts";
import type { State } from "../model/state.ts";
import {
  filterFields,
  type Filter,
  type FilterChoice,
  type FilterField,
  type Item,
} from "../model/types.ts";
import { omit } from "../ops/helpers.ts";

/** Whether an Item has the field's fact, or undefined when nothing says (§10.2). */
export function filterFact(
  item: Item,
  field: FilterField,
  sources: State["sources"],
): boolean | undefined {
  const facts = shownPreview(item)?.storeFacts;
  switch (field) {
    case "released":
      return facts?.comingSoon === undefined ? undefined : !facts.comingSoon;
    case "onSale": {
      // The time only decides whether the Price is stale, and a stale one still shows.
      const shown = shownPrice(item, { sources }, 0);
      return shown && discountPercent(shown.price) !== undefined;
    }
    default:
      return facts?.[field];
  }
}

/** The filter's active fields and their choices, in the fields' order. */
export function activeFilters(filter: Filter): [FilterField, FilterChoice][] {
  if (filter === null) return [];
  return filterFields.flatMap((field) => {
    const choice = filter[field];
    return choice === undefined ? [] : [[field, choice]];
  });
}

/** A filter as it is stored: only its active fields, in the fields' order, or `null` with none. */
export function storedFilter(filter: Filter): Filter {
  const active = activeFilters(filter);
  return active.length === 0 ? null : Object.fromEntries(active);
}

/** Whether two filters hide the same Items: the same choice, or none, for every field. */
export const sameFilter = (a: Filter, b: Filter): boolean =>
  filterFields.every((field) => a?.[field] === b?.[field]);

/**
 * The filter with one field changed, or turned Off with `null`. Its keys are in the fields' order, so that
 * the same choices are always the same data, and with none active it is `null`.
 */
export function withFilterChoice(
  filter: Filter,
  field: FilterField,
  choice: FilterChoice | null,
): Filter {
  const others: NonNullable<Filter> = omit(filter ?? {}, field);
  return storedFilter(
    choice === null ? others : { ...others, [field]: choice },
  );
}

/**
 * A test of whether an Item passes every active field: Include keeps only the Items known to have it, and
 * Exclude hides only those, so an Item with no data for a field is hidden by the one and kept by the other.
 */
export function filterMatcher(
  filter: Filter,
  sources: State["sources"],
): (item: Item) => boolean {
  const active = activeFilters(filter);
  return (item) =>
    active.every(
      ([field, choice]) =>
        (filterFact(item, field, sources) === true) === (choice === "include"),
    );
}

/**
 * The fields that at least one of the Items has data for, in the fields' order, each with how many of the
 * Items have it: the fields worth offering (§10.2).
 */
export function knownFilterFields(
  items: readonly Item[],
  sources: State["sources"],
): ReadonlyMap<FilterField, number> {
  const known = new Map<FilterField, number>();
  for (const field of filterFields)
    for (const item of items) {
      const fact = filterFact(item, field, sources);
      if (fact !== undefined)
        known.set(field, (known.get(field) ?? 0) + Number(fact));
    }
  return known;
}
