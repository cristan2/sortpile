import {
  isOwnPile,
  pileIdsInOrder,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";

/**
 * The Own piles an Item can move to (§4.9), in the panel's order: all but its own. None for an Item that only
 * Sources deliver, as their Piles are what they deliver.
 */
export function pilesToMoveTo(state: State, itemId: Id): readonly Id[] {
  const own = state.items[itemId]?.ownPileId;
  if (own === undefined) return [];
  return pileIdsInOrder(state).filter(
    (id) => id !== own && isOwnPile(state, id),
  );
}

/** The operation that moves an Item to an Own pile, or null when it can't go there or is there already. */
export function moveToPile(
  state: State,
  itemId: Id,
  pileId: Id,
): Operation | null {
  return pilesToMoveTo(state, itemId).includes(pileId)
    ? { kind: "moveItemsToPile", itemIds: [itemId], pileId }
    : null;
}
