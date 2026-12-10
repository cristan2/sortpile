// The Source operations of SPEC §4: refresh with the Orphan rule, and Source deletion.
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
  contentKey,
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
 * The Item with what its row brings besides its content (§4.3): the row's `catalogQuery`, and the row's
 * preview, fetched at `now`. The row's preview belongs to the Target URL, so an Item whose Metadata URL
 * is another (a catalog entry's, a custom one) keeps the preview it has.
 */
function withRowData(item: Item, row: SourceRow, now: Timestamp): Item {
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
 * Refreshes a Source with the rows of a new fetch (§4.3), and returns the ids of the Items it created.
 * Rows are matched to the Source's Items by identity (`contentKey`); a row repeating an earlier one's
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
  const current = new Map<string, Item>();
  /** Items sharing an identity with an earlier one of the Pile: they go, as if no longer delivered. */
  const repeated: Item[] = [];
  for (const id of source.itemIds) {
    const item = tx.require("items", id);
    const key = contentKey(item);
    if (current.has(key)) repeated.push(item);
    else current.set(key, item);
  }

  let orphans: Map<string, Item> | undefined;
  const seen = new Set<string>();
  const delivered: Record<Id, Item> = {};
  const itemIds: Id[] = [];
  const created: Id[] = [];
  contents.forEach((content, index) => {
    const key = contentKey(content);
    if (seen.has(key)) return;
    seen.add(key);
    const row = rows[index] as SourceRow;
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
        ? (orphans ??= orphansOf(tx, source.id)).get(key)
        : undefined;
    if (orphan !== undefined) {
      // Re-adopted: back in the Pile and out of My pile, with its Cards as they are.
      item = withRowData(
        { ...orphan, inMyPile: false, origins: [origin] },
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
        {
          ...existing,
          origins: [
            ...existing.origins.filter((o) => o.sourceId !== source.id),
            origin,
          ],
        },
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
 * This Source's Orphans by identity: Items in My pile with no origin whose `originalSourceId` is the
 * Source. Of several with one identity, the oldest. A refresh re-adopts them rather than adding the
 * Item again (§4.3).
 */
function orphansOf(tx: Transaction, sourceId: Id): Map<string, Item> {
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
    const key = contentKey(item);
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
