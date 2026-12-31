import {
  comparableTitle,
  isBoxdCodeQuery,
  isGogProductQuery,
  isGoodreadsQuery,
  isIsbnQuery,
  isOpenLibraryQuery,
  isLetterboxdSlugQuery,
  isImdbQuery,
  isSteamAppQuery,
  metadataUrl,
  NEVER_FETCHED,
  neededCatalogQuery,
  type CatalogEntry,
  type CatalogQuery,
  type Id,
  type Item,
  type ItemCatalogQuery,
  type Preview,
  type State,
} from "@sortpile/core";

/**
 * Catalog entries kept with their Items (§5.5.4). Storing one is not an operation (§9.2): it is fetched
 * data, not a change the user made, so it isn't undone, and undo doesn't take it away.
 */

/**
 * A query as a string, so that Items asking the same thing share one answer. Titles are compared as the
 * server compares them (`comparableTitle`, §5.5.4), so "Arrival" and "arrival" are one query.
 */
export function catalogQueryKey(query: CatalogQuery): string {
  if (isSteamAppQuery(query)) return `steam:${query.steamAppId}`;
  if (isGogProductQuery(query)) return `gog:${query.gogProductId}`;
  if (isIsbnQuery(query))
    return `isbn:${query.isbn}:${query.goodreadsId ?? ""}`;
  if (isGoodreadsQuery(query)) return `goodreads:${query.goodreadsId}`;
  if (isOpenLibraryQuery(query)) return `openlibrary:${query.openLibraryId}`;
  if (isLetterboxdSlugQuery(query)) return `letterboxd:${query.letterboxdSlug}`;
  if (isBoxdCodeQuery(query)) return `boxd:${query.boxdCode}`;
  return isImdbQuery(query)
    ? `imdb:${query.imdbId.toLowerCase()}`
    : `title:${query.year}:${comparableTitle(query.title)}`;
}

/** The key of the query an Item needs, or undefined when it needs none. */
export function neededQueryKey(item: Item): string | undefined {
  const query = neededCatalogQuery(item);
  return query === undefined ? undefined : catalogQueryKey(query);
}

/**
 * The Items that take a catalog entry found for their query (keyed by `catalogQueryKey`), with it
 * stored on them. Only Items still without an entry and still needing that query take it. When the
 * entry gives an Item another Metadata URL (catalog mode), the preview it had belongs to the old URL
 * (a Letterboxd row's, say), so it goes: otherwise it would look fresh and the TMDB Preview would never
 * be fetched. One stored as never fetched, a row's fallback or a page's own (§18.5), stays until the new
 * one replaces it: it is asked for all the same.
 */
export function itemsWithEntries(
  state: State,
  entries: ReadonlyMap<string, CatalogEntry>,
): Record<Id, Item> {
  const changed: Record<Id, Item> = {};
  for (const item of Object.values(state.items)) {
    const key = neededQueryKey(item);
    const entry = key === undefined ? undefined : entries.get(key);
    if (entry === undefined) continue;
    const withEntry: Item = { ...item, catalogEntry: { ...entry } };
    if (
      metadataUrl(withEntry) !== metadataUrl(item) &&
      item.preview?.fetchedAt !== NEVER_FETCHED
    )
      delete (withEntry as { preview?: Preview }).preview;
    changed[item.id] = withEntry;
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
      !sameQuery(old.catalogQuery, current.catalogQuery)
    )
      continue;
    carried[id] = { ...current, catalogEntry: old.catalogEntry };
  }
  return carried;
}

/** Whether two Items' `catalogQuery` ask the same thing. */
function sameQuery(
  a: ItemCatalogQuery | undefined,
  b: ItemCatalogQuery | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return catalogQueryKey(a) === catalogQueryKey(b);
}
