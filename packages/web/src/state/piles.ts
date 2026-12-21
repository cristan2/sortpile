import {
  MY_PILE_ID,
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
  /** The Source that fills it; none for Everything else. */
  readonly source?: Source;
}

export const MY_PILE_NAME = "Everything else";

/** The Piles of the panel: Everything else first (§4.6), then one per Source, oldest Source first. */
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

/**
 * The names of the Piles that hold some of these Items, in the panel's order (Everything else first, then the
 * Sources oldest first), each once: what a Card's duplicate marker names (§5.6.4).
 */
export function pileNames(state: State, itemIds: readonly Id[]): string[] {
  let mine = false;
  const sourceIds = new Set<Id>();
  for (const id of itemIds) {
    const item = state.items[id];
    if (item === undefined) continue;
    if (item.inMyPile) mine = true;
    for (const origin of item.origins) sourceIds.add(origin.sourceId);
  }
  const sources = [...sourceIds]
    .flatMap((id) => state.sources[id] ?? [])
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  return [...(mine ? [MY_PILE_NAME] : []), ...sources.map((s) => s.name)];
}

/** How many Cards an Item has, on all Boards: what deleting it removes too (§4.6). */
export function cardCount(state: State, itemId: Id): number {
  return Object.values(state.cards).filter((card) => card.itemId === itemId)
    .length;
}
