// What a Source delivers, how its Items are told apart, and in what order its Pile lists them (SPEC §4).
import { isUrl } from "../model/item.ts";
import type { State } from "../model/state.ts";
import type {
  Id,
  Item,
  ItemContent,
  Preview,
  Source,
  TitleYearQuery,
  Timestamp,
} from "../model/types.ts";
import { normalizeUrl } from "../urls/normalize.ts";

/** A preview a Source row brings with it: a Preview without its fetch time, which the refresh that stores it sets. */
export type RowPreview = Omit<Preview, "fetchedAt">;

/**
 * One row of a Source's fetch: a Target URL or a text, the Source's own rank for it when it has one
 * (§4.2), and when it was added to the Source, when the Source says. A row may also bring the Item's
 * preview, for Sources whose pages no provider may fetch (a Letterboxd export, ADR 0004), and the title
 * and year to look its catalog entry up with (§5.5.4).
 */
export type SourceRow = ItemContent & {
  readonly rank?: number;
  readonly addedToSourceAt?: Timestamp;
  readonly preview?: RowPreview;
  readonly catalogQuery?: TitleYearQuery;
};

/** Starts the identity of a Plain-text Item. No key `normalizeUrl` makes starts with it. */
const TEXT_KEY_PREFIX = "text:";

/**
 * The identity of an Item within a Source (§4.3): the normalized Target URL (§5.2), or the text of a
 * Plain-text Item. A URL that doesn't normalize keeps its own trimmed spelling.
 */
export function contentKey(content: ItemContent): string {
  if (content.text !== undefined) return TEXT_KEY_PREFIX + content.text;
  return normalizeUrl(content.targetUrl) ?? content.targetUrl.trim();
}

/** Whether a row holds exactly one of a text and an `http(s)` Target URL. */
export function isValidRow(row: SourceRow): boolean {
  if (row.text !== undefined) return row.targetUrl === undefined;
  return typeof row.targetUrl === "string" && isUrl(row.targetUrl);
}

/**
 * Pile order (§4.2): the Source's own ranking first, lowest rank first, then the Items it doesn't
 * rank; within each, the order of delivery (`receivedIndex`). Items that don't name the Source come
 * last, in their stored order.
 */
export function pileOrder(
  source: Pick<Source, "id" | "itemIds">,
  items: Readonly<Record<Id, Item>>,
): Item[] {
  const entries = source.itemIds.flatMap((id, stored) => {
    const item = items[id];
    if (item === undefined) return [];
    const origin = item.origins.find((o) => o.sourceId === source.id);
    return [{ item, origin, stored }];
  });
  entries.sort((a, b) => {
    if (a.origin === undefined || b.origin === undefined)
      return (
        Number(a.origin === undefined) - Number(b.origin === undefined) ||
        a.stored - b.stored
      );
    const rankA = a.origin.sourceRank;
    const rankB = b.origin.sourceRank;
    if (rankA !== undefined && rankB !== undefined && rankA !== rankB)
      return rankA - rankB;
    if ((rankA === undefined) !== (rankB === undefined))
      return rankA === undefined ? 1 : -1;
    return a.origin.receivedIndex - b.origin.receivedIndex;
  });
  return entries.map((entry) => entry.item);
}

/** Whether a Pile other than this Source's holds the Item too: My pile, or another Source's. */
function inAnotherPile(item: Item, sourceId: Id): boolean {
  return (
    item.inMyPile || item.origins.some((origin) => origin.sourceId !== sourceId)
  );
}

/**
 * How many of a Source's Items another Pile holds too (My pile, or another Source's after a merge): what
 * "apply import options to all Items" also changes there (§5.5.3), since an Item is shared.
 */
export function itemsInOtherPiles(state: State, sourceId: Id): number {
  const source = state.sources[sourceId];
  if (source === undefined) return 0;
  let count = 0;
  for (const id of source.itemIds) {
    const item = state.items[id];
    if (item !== undefined && inAnotherPile(item, sourceId)) count++;
  }
  return count;
}

/**
 * How many Cards deleting a Source with **Delete Cards** removes (§4.5): those of its Items that no
 * other Pile holds, which would otherwise become Orphans.
 */
export function cardsOnlyFromSource(state: State, sourceId: Id): number {
  const source = state.sources[sourceId];
  if (source === undefined) return 0;
  const leaving = new Set<Id>();
  for (const id of source.itemIds) {
    const item = state.items[id];
    if (item !== undefined && !inAnotherPile(item, sourceId)) leaving.add(id);
  }
  if (leaving.size === 0) return 0;
  let count = 0;
  for (const card of Object.values(state.cards))
    if (leaving.has(card.itemId)) count++;
  return count;
}
