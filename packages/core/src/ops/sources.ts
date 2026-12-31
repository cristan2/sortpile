// The Source operations of SPEC §4: refresh with the Orphan rule, top-up, and Source deletion.
import { metadataUrl } from "../model/item.ts";
import { mergeTags } from "../model/tags.ts";
import type {
  Id,
  Item,
  ItemContent,
  Origin,
  Source,
  Timestamp,
} from "../model/types.ts";
import {
  identifiesByFilm,
  identityKey,
  isValidRow,
  pileOrder,
  type SourceRow,
} from "../sources/rows.ts";
import { OperationError } from "./errors.ts";
import { omit, removeItems, withHiddenPiles, without } from "./helpers.ts";
import { importedOptions, withImportedOptions } from "./itemOptions.ts";
import type { Transaction } from "./transaction.ts";

/**
 * The `fetchedAt` of a preview that only holds the place of a fetched one, a row's fallback or a page's own
 * (§18.5): older than any age, so the preview loader fetches the one that replaces it.
 */
export const NEVER_FETCHED = 0;

/** The Items that have a Card on some Board. One pass over the Cards. */
function itemsWithCards(tx: Transaction): Set<Id> {
  const ids = new Set<Id>();
  for (const card of tx.all("cards")) ids.add(card.itemId);
  return ids;
}

function contentOf(row: SourceRow): ItemContent {
  if (!isValidRow(row)) {
    throw new OperationError(
      "invalid",
      "A Source row has either a text or a Target URL starting with http:// or https://.",
    );
  }
  return row.text !== undefined
    ? { text: row.text }
    : { targetUrl: row.targetUrl };
}

/**
 * The Item with what its row brings besides its content (§4.3): the row's `catalogQuery` and `rowTitle`, its catalog
 * entry when the Item has none yet (an exact match, §5.5.4), and the row's preview, fetched at `now`, or
 * its fallback preview when the Item has none, as never fetched. The row's preview belongs to the Target
 * URL, so an Item whose Metadata URL is another (a catalog entry's, a custom one) keeps the preview it has.
 */
function withRowData(base: Item, row: SourceRow, now: Timestamp): Item {
  const item: Item =
    base.catalogEntry === undefined && row.catalogEntry !== undefined
      ? { ...base, catalogEntry: { ...row.catalogEntry } }
      : base;
  const ownPreview = metadataUrl(item) === item.targetUrl;
  const preview =
    row.preview !== undefined && ownPreview
      ? { preview: { ...row.preview, fetchedAt: now } }
      : row.fallbackPreview !== undefined &&
          ownPreview &&
          item.preview === undefined
        ? { preview: { ...row.fallbackPreview, fetchedAt: NEVER_FETCHED } }
        : {};
  const catalogQuery =
    row.catalogQuery === undefined
      ? {}
      : { catalogQuery: { ...row.catalogQuery } };
  const rowTitle =
    row.rowTitle === undefined ? {} : { rowTitle: { ...row.rowTitle } };
  return { ...item, ...preview, ...catalogQuery, ...rowTitle };
}

/**
 * Takes this Source's origin off Items that it no longer holds, and applies §4.3's rule to those left
 * with no origin and not in My pile: one with a Card becomes an Orphan when `keepCards`, otherwise it
 * is deleted with its Cards. The caller takes the Items out of the Source's `itemIds` first, or removes
 * the Source.
 */
function release(
  tx: Transaction,
  sourceId: Id,
  items: readonly Item[],
  keepCards: boolean,
): void {
  let withCards: Set<Id> | undefined;
  const doomed = new Set<Id>();
  for (const item of items) {
    const origins = item.origins.filter((o) => o.sourceId !== sourceId);
    if (origins.length > 0 || item.inMyPile) {
      tx.update("items", { ...item, origins });
      continue;
    }
    withCards ??= itemsWithCards(tx);
    if (keepCards && withCards.has(item.id)) {
      tx.update("items", {
        ...item,
        origins,
        inMyPile: true,
        originalSourceId: item.originalSourceId ?? sourceId,
      });
    } else doomed.add(item.id);
  }
  removeItems(tx, doomed);
}

/**
 * The Item with the row's content, when its Source tells Items apart by something else than it (the
 * Letterboxd diary, by title and year, §6): an Item the feed added gets the export row's `boxd.it` URL.
 * Otherwise the Item keeps its content, as its row's content has the same identity.
 */
function withRowContent(
  source: Source,
  item: Item,
  content: ItemContent,
): Item {
  if (
    !identifiesByFilm(source.kind) ||
    content.targetUrl === undefined ||
    content.targetUrl === item.targetUrl
  )
    return item;
  return { ...omit(item, "text"), targetUrl: content.targetUrl };
}

/** The identity of `source`'s rows and Items (§4.3). */
function identityOf(source: Source) {
  return (thing: Parameters<typeof identityKey>[1]): string =>
    identityKey(source.kind, thing);
}

/** The origin a row of `source` gives its Item, received at `receivedIndex` (§4.2). */
function originOf(
  source: Source,
  row: SourceRow,
  receivedIndex: number,
): Origin {
  return {
    sourceId: source.id,
    receivedIndex,
    ...(row.rank === undefined ? {} : { sourceRank: row.rank }),
    ...(row.addedToSourceAt === undefined
      ? {}
      : { addedToSourceAt: row.addedToSourceAt }),
    ...ownRatingOf(row),
    ...(row.liked === true ? { liked: true } : {}),
    ...userTagsOf(row),
  };
}

/** The User tags a row delivers, as origin fields: none when it has none. */
function userTagsOf(row: SourceRow): Pick<Origin, "userTags"> {
  const userTags = mergeTags(row.userTags);
  return userTags.length === 0 ? {} : { userTags };
}

/** The Own rating a row or an origin holds, with its date, as origin fields. */
function ownRatingOf(
  from: Pick<Origin, "ownRating" | "ownRatedAt">,
): Pick<Origin, "ownRating" | "ownRatedAt"> {
  if (from.ownRating === undefined) return {};
  return {
    ownRating: from.ownRating,
    ...(from.ownRatedAt === undefined ? {} : { ownRatedAt: from.ownRatedAt }),
  };
}

/**
 * The origin a refresh gives an Item the Pile already holds (§4.3): `origin`, the row's, but with the
 * Own rating of `old` when `old`'s is dated later than the row's rating or the row's unrated day. A row
 * without a date replaces it, as do rows of Sources that don't date ratings.
 */
function refreshedOrigin(
  origin: Origin,
  row: SourceRow,
  old: Origin | undefined,
): Origin {
  if (
    old?.ownRating === undefined ||
    old.ownRatedAt === undefined ||
    row.ownRatedAt === undefined ||
    old.ownRatedAt <= row.ownRatedAt
  )
    return origin;
  return {
    ...omit(origin, "ownRating", "ownRatedAt"),
    ...ownRatingOf(old),
  };
}

/**
 * The origin of an Item the Pile already holds, after a top-up row of it (§4.3): the row's like, and
 * the row's Own rating unless the origin's is dated later. A top-up row without a rating keeps the
 * origin's: a diary entry logged without stars doesn't unrate the film (§6). Undefined when nothing
 * changes.
 */
function toppedUpOrigin(origin: Origin, row: SourceRow): Origin | undefined {
  const replaceRating =
    row.ownRating !== undefined &&
    !(
      origin.ownRating !== undefined &&
      origin.ownRatedAt !== undefined &&
      (row.ownRatedAt === undefined || row.ownRatedAt < origin.ownRatedAt)
    );
  const rating = ownRatingOf(replaceRating ? row : origin);
  const liked = row.liked === true ? { liked: true as const } : {};
  if (
    rating.ownRating === origin.ownRating &&
    rating.ownRatedAt === origin.ownRatedAt &&
    liked.liked === origin.liked
  )
    return undefined;
  return {
    ...omit(origin, "ownRating", "ownRatedAt", "liked"),
    ...rating,
    ...liked,
  };
}

/** A row's content with its `catalogQuery`, as its identity reads it. */
function withCatalogQuery(content: ItemContent, row: SourceRow) {
  return row.catalogQuery === undefined
    ? content
    : { ...content, catalogQuery: row.catalogQuery };
}

/**
 * Refreshes a Source with the rows of a new fetch (§4.3), and returns the ids of the Items it created.
 * Rows are matched to the Source's Items by identity (`identityKey`); a row repeating an earlier one's
 * identity is ignored. Matched Items keep their content and get their new rank, position,
 * `addedToSourceAt` and what else the row brings (`withRowData`); an Orphan of this Source that is delivered again is re-adopted (`orphansOf`);
 * other rows become new Items; the rest lose this Source, as `release` says, keeping their
 * Cards as Orphans. The Pile is then put in Pile order, and the Source is marked refreshed.
 */
export function refreshSource(
  tx: Transaction,
  source: Source,
  rows: readonly SourceRow[],
): Id[] {
  const contents = rows.map(contentOf);
  const keyOf = identityOf(source);
  const current = new Map<string, Item>();
  /** Items sharing an identity with an earlier one of the Pile: they go, as if no longer delivered. */
  const repeated: Item[] = [];
  for (const id of source.itemIds) {
    const item = tx.require("items", id);
    const key = keyOf(item);
    if (current.has(key)) repeated.push(item);
    else current.set(key, item);
  }

  let orphans: Map<string, Item> | undefined;
  const seen = new Set<string>();
  const delivered: Record<Id, Item> = {};
  const itemIds: Id[] = [];
  const created: Id[] = [];
  contents.forEach((content, index) => {
    const row = rows[index] as SourceRow;
    const key = keyOf(withCatalogQuery(content, row));
    if (seen.has(key)) return;
    seen.add(key);
    const origin = originOf(source, row, itemIds.length);
    const existing = current.get(key);
    let item: Item;
    const orphan =
      existing === undefined
        ? (orphans ??= orphansOf(tx, source)).get(key)
        : undefined;
    if (orphan !== undefined) {
      // Re-adopted: back in the Pile and out of My pile, with its Cards as they are.
      item = withRowData(
        withRowContent(
          source,
          { ...orphan, inMyPile: false, origins: [origin] },
          content,
        ),
        row,
        tx.now,
      );
      tx.update("items", item);
    } else if (existing === undefined) {
      item = withRowData(
        newSourceItem(tx, source, content, origin),
        row,
        tx.now,
      );
      tx.put("items", item);
      created.push(item.id);
    } else {
      item = withRowData(
        withRowContent(
          source,
          {
            ...existing,
            origins: [
              ...existing.origins.filter((o) => o.sourceId !== source.id),
              refreshedOrigin(
                origin,
                row,
                existing.origins.find((o) => o.sourceId === source.id),
              ),
            ],
          },
          content,
        ),
        row,
        tx.now,
      );
      tx.update("items", item);
    }
    delivered[item.id] = item;
    itemIds.push(item.id);
  });

  tx.update("sources", {
    ...omit(source, "lastError"),
    itemIds: pileOrder({ id: source.id, itemIds }, delivered).map((i) => i.id),
    lastRefreshedAt: tx.now,
  });
  const gone = [...current.entries()]
    .filter(([key]) => !seen.has(key))
    .map(([, item]) => item);
  gone.push(...repeated);
  release(tx, source.id, gone, true);
  return created;
}

/**
 * Tops a Source up with the rows of a fetch that holds only its latest entries (§4.3, the Letterboxd
 * diary's RSS feed, §6), and returns the ids of the Items it created. Rows the Pile already holds, by
 * identity, keep their Item as it is but for the row's like and Own rating (`toppedUpOrigin`); an Orphan
 * of this Source is re-adopted as `refreshSource` does; other rows become new Items. No Item is removed,
 * and the Items already there keep their rank, so the Pile order only places the new ones among them.
 * The Source is marked refreshed.
 */
export function topUpSource(
  tx: Transaction,
  source: Source,
  rows: readonly SourceRow[],
): Id[] {
  const contents = rows.map(contentOf);
  const keyOf = identityOf(source);
  const held: Record<Id, Item> = {};
  /** The Pile's Items by identity, until a row tops one up. */
  const heldByKey = new Map<string, Item>();
  const seen = new Set<string>();
  let nextIndex = 0;
  for (const id of source.itemIds) {
    const item = tx.require("items", id);
    held[id] = item;
    const itemKey = keyOf(item);
    seen.add(itemKey);
    if (!heldByKey.has(itemKey)) heldByKey.set(itemKey, item);
    const origin = item.origins.find((o) => o.sourceId === source.id);
    if (origin !== undefined)
      nextIndex = Math.max(nextIndex, origin.receivedIndex + 1);
  }

  let orphans: Map<string, Item> | undefined;
  const itemIds = [...source.itemIds];
  const created: Id[] = [];
  contents.forEach((content, index) => {
    const row = rows[index] as SourceRow;
    const key = keyOf(withCatalogQuery(content, row));
    const heldItem = heldByKey.get(key);
    if (heldItem !== undefined) {
      heldByKey.delete(key);
      const item = withToppedUpOrigin(heldItem, source.id, row);
      if (item !== heldItem) {
        tx.update("items", item);
        held[item.id] = item;
      }
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    const origin = originOf(source, row, nextIndex++);
    const orphan = (orphans ??= orphansOf(tx, source)).get(key);
    let item: Item;
    if (orphan !== undefined) {
      // Re-adopted: back in the Pile and out of My pile, with its Cards and its content as they are.
      item = withRowData(
        { ...orphan, inMyPile: false, origins: [origin] },
        row,
        tx.now,
      );
      tx.update("items", item);
    } else {
      item = withRowData(
        newSourceItem(tx, source, content, origin),
        row,
        tx.now,
      );
      tx.put("items", item);
      created.push(item.id);
    }
    held[item.id] = item;
    itemIds.push(item.id);
  });

  tx.update("sources", {
    ...omit(source, "lastError"),
    itemIds: pileOrder({ id: source.id, itemIds }, held).map((i) => i.id),
    lastRefreshedAt: tx.now,
  });
  return created;
}

/** The Item with its origin of `sourceId` topped up by `row`, or the Item itself when nothing changes. */
function withToppedUpOrigin(item: Item, sourceId: Id, row: SourceRow): Item {
  const index = item.origins.findIndex((o) => o.sourceId === sourceId);
  const origin = item.origins[index];
  if (origin === undefined) return item;
  const next = toppedUpOrigin(origin, row);
  if (next === undefined) return item;
  return { ...item, origins: item.origins.with(index, next) };
}

/**
 * This Source's Orphans by identity: Items in My pile with no origin whose `originalSourceId` is the
 * Source. Of several with one identity, the oldest. A refresh re-adopts them rather than adding the
 * Item again (§4.3).
 */
function orphansOf(tx: Transaction, source: Source): Map<string, Item> {
  const sourceId = source.id;
  const keyOf = identityOf(source);
  const found = new Map<string, Item>();
  const candidates = tx
    .all("items")
    .filter(
      (item) =>
        item.inMyPile &&
        item.origins.length === 0 &&
        item.originalSourceId === sourceId,
    )
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  for (const item of candidates) {
    const key = keyOf(item);
    if (!found.has(key)) found.set(key, item);
  }
  return found;
}

/** A new Item of a Source, with its import options (§5.5.3). */
function newSourceItem(
  tx: Transaction,
  source: Source,
  content: ItemContent,
  origin: Origin,
): Item {
  const now = tx.now;
  const { type, metadataMode } = importedOptions(source, content);
  return {
    id: tx.newId("items"),
    createdAt: now,
    updatedAt: now,
    metadataMode,
    ...(type === undefined ? {} : { type }),
    providerTags: [],
    userTags: [],
    origins: [origin],
    originalSourceId: source.id,
    inMyPile: false,
    ...content,
  };
}

/**
 * Gives every Item of a Source's Pile the Source's import options (§5.5.3), Items it shares with other
 * Piles included.
 */
export function applyImportOptions(tx: Transaction, source: Source): void {
  for (const id of source.itemIds)
    tx.update("items", withImportedOptions(tx.require("items", id), source));
}

/**
 * Deletes a Source (§4.5). Its Items lose it; those in no other Pile are deleted, except that with
 * `keepCards` the ones with a Card become Orphans in My pile.
 */
export function deleteSource(
  tx: Transaction,
  source: Source,
  keepCards: boolean,
): void {
  tx.remove("sources", source.id);
  const { pileSorts, pileFilters, pileColors } = tx.settings;
  if (Object.hasOwn(pileSorts, source.id))
    tx.setSettings({ pileSorts: omit(pileSorts, source.id) });
  if (Object.hasOwn(pileFilters, source.id))
    tx.setSettings({ pileFilters: omit(pileFilters, source.id) });
  if (Object.hasOwn(pileColors, source.id))
    tx.setSettings({ pileColors: omit(pileColors, source.id) });
  tx.setSettings({
    pilesPanelOrder: without(tx.settings.pilesPanelOrder, source.id),
  });
  for (const board of tx.all("boards"))
    if (board.hiddenPileIds?.includes(source.id))
      tx.update(
        "boards",
        withHiddenPiles(board, without(board.hiddenPileIds, source.id)),
      );
  release(
    tx,
    source.id,
    source.itemIds.map((id) => tx.require("items", id)),
    keepCards,
  );
}
