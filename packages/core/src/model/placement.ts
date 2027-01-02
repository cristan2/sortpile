// Placement (SPEC §3.4, §5.6.3, ADR 0006): an Item is Placed on a Board when it, or any of its
// Duplicates, has a Card there.
import { duplicateKeys, duplicatesIndex, targetKey } from "./duplicates.ts";
import type { State } from "./state.ts";
import { boardListIds } from "./columns.ts";
import type { Board, Card, Id, Item } from "./types.ts";

/** The Cards of a Board, List by List in reading order, each in Rank on list. */
function* boardCards(state: State, board: Board): Generator<Card> {
  for (const listId of boardListIds(board)) {
    for (const cardId of state.lists[listId]?.cardIds ?? []) {
      const card = state.cards[cardId];
      if (card !== undefined) yield card;
    }
  }
}

/** The Items with a Card on a Board, each once, however many Cards it has there (§3.4). */
export function boardItems(state: State, board: Board): Item[] {
  const itemIds = new Set<Id>();
  for (const card of boardCards(state, board)) itemIds.add(card.itemId);
  return [...itemIds].flatMap((id) => state.items[id] ?? []);
}

const NO_REPEATED_CARDS: ReadonlyMap<Id, readonly Card[]> = new Map();

/**
 * The Items with several Cards on a Board, which a List moved from another Board can bring (§3.4), each
 * with its Cards in the Board's order. The same empty map while there are none, as is usual.
 */
export function repeatedCards(
  state: State,
  board: Board,
): ReadonlyMap<Id, readonly Card[]> {
  const first = new Map<Id, Card>();
  let repeated: Map<Id, Card[]> | undefined;
  for (const card of boardCards(state, board)) {
    const other = first.get(card.itemId);
    if (other === undefined) {
      first.set(card.itemId, card);
      continue;
    }
    repeated ??= new Map();
    const cards = repeated.get(card.itemId);
    if (cards === undefined) repeated.set(card.itemId, [other, card]);
    else cards.push(card);
  }
  return repeated ?? NO_REPEATED_CARDS;
}

/**
 * The Items Placed on a Board (§3.4): those with a Card there, and all of their Duplicates (§5.6.3).
 * The Piles panel hides these, or dims them with "show placed", and leaves them out of its unplaced
 * counts (§7.2). None without a Board.
 */
export function placedItemIds(state: State, board: Board | undefined): Set<Id> {
  const placed = new Set<Id>();
  if (board === undefined) return placed;
  const index = duplicatesIndex(state.items);
  for (const card of boardCards(state, board)) {
    if (placed.has(card.itemId)) continue;
    for (const id of index.withDuplicates(card.itemId)) placed.add(id);
  }
  return placed;
}

/** What adding several Items to a List of a Board would add (§3.3). */
export interface ItemsToPlace {
  /** The Items that get a Card, in the order given. */
  readonly itemIds: readonly Id[];
  /** How many were left out as Duplicates of an earlier one. */
  readonly duplicates: number;
}

/**
 * Of `itemIds`, those that get a Card when added together (§3.4): not one in `placed` (`placedItemIds` of the
 * Board), not one that `items` doesn't hold, each once, and of Duplicates only the first. The operation
 * `placeItems` adds these, and what offers it counts them, so that the two can't differ.
 */
export function itemsToPlace(
  items: State["items"],
  placed: ReadonlySet<Id>,
  itemIds: Iterable<Id>,
): ItemsToPlace {
  const index = duplicatesIndex(items);
  const seen = new Set<Id>();
  const covered = new Set<Id>();
  const taken: Id[] = [];
  let duplicates = 0;
  for (const itemId of itemIds) {
    if (seen.has(itemId) || placed.has(itemId)) continue;
    if (!Object.hasOwn(items, itemId)) continue;
    seen.add(itemId);
    if (covered.has(itemId)) {
      duplicates++;
      continue;
    }
    taken.push(itemId);
    for (const id of index.withDuplicates(itemId)) covered.add(id);
  }
  return { itemIds: taken, duplicates };
}

/**
 * The Card that places an Item on a Board (§7.2's "find the Card"): the Item's own Card there when it
 * has one, otherwise the first Card of one of its Duplicates, in the Board's order (Lists in reading order,
 * Cards in Rank on list). Undefined when the Item isn't Placed there, or there is no Board.
 */
export function placingCard(
  state: State,
  board: Board | undefined,
  itemId: Id,
): Card | undefined {
  if (board === undefined) return undefined;
  const copies = new Set(duplicatesIndex(state.items).withDuplicates(itemId));
  let first: Card | undefined;
  for (const card of boardCards(state, board)) {
    if (card.itemId === itemId) return card;
    if (first === undefined && copies.has(card.itemId)) first = card;
  }
  return first;
}

/**
 * The Card that places a URL's Item, or a Duplicate of it, on a Board (§18.6), as `placingCard` finds it.
 * Undefined when no Item has that Target URL, or none is Placed there.
 */
export function placingCardOfUrl(
  state: State,
  board: Board | undefined,
  targetUrl: string,
): Card | undefined {
  const key = targetKey(targetUrl);
  // Any Item with the URL will do: all of them are Duplicates, which share their placement.
  const item = Object.values(state.items).find((other) =>
    duplicateKeys(other).includes(key),
  );
  return item && placingCard(state, board, item.id);
}
