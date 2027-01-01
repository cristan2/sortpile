import {
  isOwnPile,
  pileIdsInOrder,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";

/**
 * The Own piles an Item can move to from a Pile it is in (§4.9), in the panel's order: all but that one. None from a
 * Source's Pile, which holds what the Source delivers, also when an Own pile has the Item too.
 */
export function pilesToMoveTo(
  state: State,
  itemId: Id,
  fromPileId: Id,
): readonly Id[] {
  const own = state.items[itemId]?.ownPileId;
  if (own === undefined || own !== fromPileId) return [];
  return pileIdsInOrder(state).filter(
    (id) => id !== own && isOwnPile(state, id),
  );
}

/** The operation that moves an Item from a Pile to an Own pile, or null when it can't go there or is there already. */
export function moveToPile(
  state: State,
  itemId: Id,
  fromPileId: Id,
  pileId: Id,
): Operation | null {
  return pilesToMoveTo(state, itemId, fromPileId).includes(pileId)
    ? { kind: "moveItemsToPile", itemIds: [itemId], pileId }
    : null;
}
