import {
  isImdbQuery,
  neededCatalogQuery,
  type CatalogEntry,
  type CatalogQuery,
  type Id,
  type Item,
  type State,
} from "@sortpile/core";

/**
 * Catalog entries kept with their Items (§5.5.4). Storing one is not an operation (§9.2): it is fetched
 * data, not a change the user made, so it isn't undone, and undo doesn't take it away.
 */

/** A query as a string, so that Items asking the same thing share one answer. */
export function catalogQueryKey(query: CatalogQuery): string {
  return isImdbQuery(query)
    ? `imdb:${query.imdbId.toLowerCase()}`
    : `title:${query.year}:${query.title}`;
}

/** The key of the query an Item needs, or undefined when it needs none. */
export function neededQueryKey(item: Item): string | undefined {
  const query = neededCatalogQuery(item);
  return query === undefined ? undefined : catalogQueryKey(query);
}

/**
 * The Items that take a catalog entry found for their query (keyed by `catalogQueryKey`), with it
 * stored on them. Only Items still without an entry and still needing that query take it.
 */
export function itemsWithEntries(
  state: State,
  entries: ReadonlyMap<string, CatalogEntry>,
): Record<Id, Item> {
  const changed: Record<Id, Item> = {};
  for (const item of Object.values(state.items)) {
    const key = neededQueryKey(item);
    const entry = key === undefined ? undefined : entries.get(key);
    if (entry !== undefined)
      changed[item.id] = { ...item, catalogEntry: { ...entry } };
  }
  return changed;
}

/**
 * After an undo or a redo, which puts whole records back (§9), the Items among `itemIds` that had a
 * catalog entry before it and lost it, with the entry carried over. Only while the entry is still the
 * answer to what the Item would ask: the same Target URL and the same `catalogQuery`.
 */
export function carriedEntries(
  before: State,
  after: State,
  itemIds: Iterable<Id>,
): Record<Id, Item> {
  const carried: Record<Id, Item> = {};
  for (const id of itemIds) {
    const old = before.items[id];
    const current = after.items[id];
    if (
      old?.catalogEntry === undefined ||
      current === undefined ||
      current.catalogEntry !== undefined
    )
      continue;
    if (
      old.targetUrl !== current.targetUrl ||
      old.catalogQuery?.title !== current.catalogQuery?.title ||
      old.catalogQuery?.year !== current.catalogQuery?.year
    )
      continue;
    carried[id] = { ...current, catalogEntry: old.catalogEntry };
  }
  return carried;
}
