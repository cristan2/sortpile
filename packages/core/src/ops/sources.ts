// The Source operations of SPEC §4: refresh with the Orphan rule, top-up, and Source deletion.
import { typeOfUrl } from "../model/catalog.ts";
import { metadataUrl } from "../model/item.ts";
import type {
  Id,
  Item,
  ItemContent,
  ItemType,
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
import { omit, removeItems } from "./helpers.ts";
import type { Transaction } from "./transaction.ts";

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
 * The Item with what its row brings besides its content (§4.3): the row's `catalogQuery`, its catalog
 * entry when the Item has none yet (an exact match, §5.5.4), and the row's preview, fetched at `now`. The
 * row's preview belongs to the Target URL, so an Item whose Metadata URL is another (a catalog entry's,
 * a custom one) keeps the preview it has.
 */
function withRowData(base: Item, row: SourceRow, now: Timestamp): Item {
  const item: Item =
    base.catalogEntry === undefined && row.catalogEntry !== undefined
      ? { ...base, catalogEntry: { ...row.catalogEntry } }
      : base;
  const preview =
    row.preview !== undefined && metadataUrl(item) === item.targetUrl
      ? { preview: { ...row.preview, fetchedAt: now } }
      : {};
  const catalogQuery =
    row.catalogQuery === undefined
      ? {}
      : { catalogQuery: { ...row.catalogQuery } };
  return { ...item, ...preview, ...catalogQuery };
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

/** An Item with its Source row's `catalogQuery`, as its identity reads it. */
function identifiable(content: ItemContent, row: SourceRow) {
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
    const key = keyOf(identifiable(content, row));
    if (seen.has(key)) return;
    seen.add(key);
    const origin: Origin = {
      sourceId: source.id,
      receivedIndex: itemIds.length,
      ...(row.rank === undefined ? {} : { sourceRank: row.rank }),
      ...(row.addedToSourceAt === undefined
        ? {}
        : { addedToSourceAt: row.addedToSourceAt }),
    };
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
              origin,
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
 * identity, are left as they are; an Orphan of this Source is re-adopted as `refreshSource` does; other
 * rows become new Items. No Item is removed, and the Items already there keep their rank, so the Pile
 * order only places the new ones among them. The Source is marked refreshed.
 */
export function topUpSource(
  tx: Transaction,
  source: Source,
  rows: readonly SourceRow[],
): Id[] {
  const contents = rows.map(contentOf);
  const keyOf = identityOf(source);
  const held: Record<Id, Item> = {};
  const seen = new Set<string>();
  let nextIndex = 0;
  for (const id of source.itemIds) {
    const item = tx.require("items", id);
    held[id] = item;
    seen.add(keyOf(item));
    const origin = item.origins.find((o) => o.sourceId === source.id);
    if (origin !== undefined)
      nextIndex = Math.max(nextIndex, origin.receivedIndex + 1);
  }

  let orphans: Map<string, Item> | undefined;
  const itemIds = [...source.itemIds];
  const created: Id[] = [];
  contents.forEach((content, index) => {
    const row = rows[index] as SourceRow;
    const key = keyOf(identifiable(content, row));
    if (seen.has(key)) return;
    seen.add(key);
    const origin: Origin = {
      sourceId: source.id,
      receivedIndex: nextIndex++,
      ...(row.rank === undefined ? {} : { sourceRank: row.rank }),
      ...(row.addedToSourceAt === undefined
        ? {}
        : { addedToSourceAt: row.addedToSourceAt }),
    };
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

/**
 * A new Item of a Source, with its import options (§5.5.3): the Source's Type, or for a `mixed` Source
 * the Type its URL implies; and `metadataMode = catalog` when the Source uses shared metadata. That mode
 * is stored before any catalog entry arrives: until one does, the Metadata URL falls back to the Target
 * URL, so a match changes the preview without rewriting the mode. A Plain-text Item has no Metadata URL,
 * so it stays `target`.
 */
function newSourceItem(
  tx: Transaction,
  source: Source,
  content: ItemContent,
  origin: Origin,
): Item {
  const now = tx.now;
  const type: ItemType | undefined =
    source.type !== "mixed"
      ? source.type
      : content.targetUrl === undefined
        ? undefined
        : typeOfUrl(content.targetUrl);
  return {
    id: tx.newId("items"),
    createdAt: now,
    updatedAt: now,
    metadataMode:
      source.useSharedMetadata && content.targetUrl !== undefined
        ? "catalog"
        : "target",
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
 * Deletes a Source (§4.5). Its Items lose it; those in no other Pile are deleted, except that with
 * `keepCards` the ones with a Card become Orphans in My pile.
 */
export function deleteSource(
  tx: Transaction,
  source: Source,
  keepCards: boolean,
): void {
  tx.remove("sources", source.id);
  release(
    tx,
    source.id,
    source.itemIds.map((id) => tx.require("items", id)),
    keepCards,
  );
}
