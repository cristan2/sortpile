// Placement (SPEC §3.4, §5.6.3, ADR 0006): an Item is Placed on a Board when it, or any of its
// Duplicates, has a Card there.
import { duplicatesIndex } from "./duplicates.ts";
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

/** The Items with a Card on a Board, each once: a Board holds at most one Card of an Item (§3.4). */
export function boardItems(state: State, board: Board): Item[] {
  return [...boardCards(state, board)].flatMap(
    (card) => state.items[card.itemId] ?? [],
  );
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
