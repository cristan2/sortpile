import {
  placingCard,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import type { Drop } from "../drag/types.ts";

/**
 * The position in the resulting order for a drop into gap `gap` among `shown`, the ids the user saw,
 * which may be a subset of `order` (a search hides Cards). `moving` is the id being moved when it is in
 * `order` already. Returns null when the drop changes nothing.
 *
 * The moved id lands right before the next shown id after the gap; with none, right after the previous
 * shown one; with neither, at the end. So it lands next to what the user saw, whatever is hidden.
 */
export function gapToIndex(
  order: readonly Id[],
  shown: readonly Id[],
  gap: number,
  moving: Id | undefined,
): number | null {
  const rest = order.filter((id) => id !== moving);
  const next = shown.slice(gap).find((id) => id !== moving);
  const previous = shown
    .slice(0, gap)
    .findLast((id) => id !== moving && rest.includes(id));
  let index: number;
  if (next !== undefined && rest.includes(next)) index = rest.indexOf(next);
  else if (previous !== undefined) index = rest.indexOf(previous) + 1;
  else if (moving !== undefined && order.includes(moving)) return null;
  else index = rest.length;
  return moving !== undefined && order.indexOf(moving) === index ? null : index;
}

/** The id of the Card an Item has on a Board, if any (§3.4: at most one). */
function cardOfItemOnBoard(
  state: State,
  boardId: Id,
  itemId: Id,
): Id | undefined {
  for (const listId of state.boards[boardId]?.listIds ?? []) {
    for (const cardId of state.lists[listId]?.cardIds ?? []) {
      if (state.cards[cardId]?.itemId === itemId) return cardId;
    }
  }
  return undefined;
}

/**
 * The operation a drop makes (§8.3–§8.5), or null when it makes none: a drop where the dragged thing
 * already was, or a drop that doesn't fit (a Card on another Board's List, a target that's gone).
 */
export function dropOperation(state: State, drop: Drop): Operation | null {
  const { source, target, gap, shownIds } = drop;
  switch (source.kind) {
    case "card":
    case "item": {
      if (target.kind !== "list") return null;
      const list = state.lists[target.listId];
      if (list === undefined) return null;
      const cardId =
        source.kind === "card"
          ? source.cardId
          : cardOfItemOnBoard(state, list.boardId, source.itemId);
      const card = cardId === undefined ? undefined : state.cards[cardId];
      if (source.kind === "card") {
        const from = card && state.lists[card.listId];
        if (from === undefined || from.boardId !== list.boardId) return null;
      } else if (
        card === undefined &&
        placingCard(state, state.boards[list.boardId], source.itemId) !==
          undefined
      ) {
        // Placed through a Duplicate's Card: the Board holds the game already (§3.4). Its row can't
        // be dragged (§8.4); this only covers a drag that began before the Duplicate was placed.
        return null;
      }
      const inList = card?.listId === list.id ? card.id : undefined;
      const toIndex = gapToIndex(list.cardIds, shownIds, gap, inList);
      if (toIndex === null) return null;
      return source.kind === "card"
        ? {
            kind: "moveCard",
            cardId: source.cardId,
            toListId: list.id,
            toIndex,
          }
        : {
            kind: "placeItem",
            itemId: source.itemId,
            listId: list.id,
            index: toIndex,
          };
    }
    case "list": {
      if (target.kind !== "board") return null;
      const board = state.boards[target.boardId];
      if (board === undefined || !board.listIds.includes(source.listId))
        return null;
      const toIndex = gapToIndex(board.listIds, shownIds, gap, source.listId);
      return toIndex === null
        ? null
        : { kind: "reorderLists", listId: source.listId, toIndex };
    }
    case "board": {
      if (target.kind !== "boards") return null;
      const order = state.settings.boardOrder;
      if (!order.includes(source.boardId)) return null;
      const toIndex = gapToIndex(order, shownIds, gap, source.boardId);
      return toIndex === null
        ? null
        : { kind: "reorderBoards", boardId: source.boardId, toIndex };
    }
  }
}
