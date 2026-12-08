import {
  MY_PILE_ID,
  type Board,
  type Id,
  type Item,
  type Source,
  type State,
} from "@sortpile/core";

/** A Pile as the Piles panel shows it (§7.2). */
export interface Pile {
  /** `MY_PILE_ID`, or the Source's id. */
  readonly id: Id;
  readonly name: string;
  /** In Pile order. */
  readonly items: readonly Item[];
  /** The Source that fills it; none for My pile. */
  readonly source?: Source;
}

export const MY_PILE_NAME = "My pile";

/** The Piles of the panel: My pile first (§4.6), then one per Source, oldest Source first. */
export function piles(state: State): Pile[] {
  const mine = Object.values(state.items)
    .filter((item) => item.inMyPile)
    // The order they were added in. Items added together share `createdAt`; ids are compared in plain
    // string order, as core's `addItemsFromLines` sorts them.
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const sources = Object.values(state.sources).sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
  );
  return [
    { id: MY_PILE_ID, name: MY_PILE_NAME, items: mine },
    ...sources.map((source) => ({
      id: source.id,
      name: source.name,
      items: source.itemIds.flatMap((id) => state.items[id] ?? []),
      source,
    })),
  ];
}

/** The Items that are placed: those with a Card on this Board (§3.4). None without a Board. */
export function placedItemIds(state: State, board: Board | undefined): Set<Id> {
  const placed = new Set<Id>();
  for (const listId of board?.listIds ?? []) {
    for (const cardId of state.lists[listId]?.cardIds ?? []) {
      const card = state.cards[cardId];
      if (card !== undefined) placed.add(card.itemId);
    }
  }
  return placed;
}

/** How many Cards an Item has, on all Boards: what deleting it removes too (§4.6). */
export function cardCount(state: State, itemId: Id): number {
  return Object.values(state.cards).filter((card) => card.itemId === itemId)
    .length;
}
