import type { Id, List, State } from "@sortpile/core";

/** What deleting a List would delete with it (§3.2), for the dialog that asks. */
export interface ListDeletion {
  /** The List's Cards, those the search or the filter hides too. */
  readonly cards: number;
  /** The Cards their Items have in other Lists, on any Board, which go only when the Items do. */
  readonly otherCards: number;
}

export function listDeletion(state: State, list: List): ListDeletion {
  const itemIds = new Set<Id>();
  for (const id of list.cardIds) {
    const card = state.cards[id];
    if (card !== undefined) itemIds.add(card.itemId);
  }
  const otherCards = Object.values(state.cards).filter(
    (card) => card.listId !== list.id && itemIds.has(card.itemId),
  ).length;
  return { cards: list.cardIds.length, otherCards };
}
