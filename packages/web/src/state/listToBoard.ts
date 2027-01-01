import {
  boardListIds,
  placedItemIds,
  type Board,
  type Id,
  type List,
  type State,
} from "@sortpile/core";
import { displayName } from "../names.ts";

/** The Boards a List can move to (§3.2), in the Board picker's order: the others, but for locked ones (§3.6). */
export function otherBoards(state: State, list: List): Board[] {
  return state.settings.boardOrder.flatMap((id) => {
    const board = state.boards[id];
    return board === undefined || id === list.boardId || board.locked
      ? []
      : [board];
  });
}

/**
 * What the app says once a List has moved to another Board (§3.2), from the state before the move: where
 * it went, and how many of its Cards were Placed there already (§3.4).
 */
export function movedToBoardText(
  before: State,
  list: List,
  toBoard: Board,
): string {
  const moved = `Moved ${displayName(list.title)} to ${displayName(toBoard.name)}.`;
  const placed = placedItemIds(before, toBoard);
  const count = list.cardIds.filter((id) => {
    const card = before.cards[id];
    return card !== undefined && placed.has(card.itemId);
  }).length;
  if (count === 0) return moved;
  return count === 1
    ? `${moved} 1 of its Cards was already on that Board, and now shows twice.`
    : `${moved} ${count} of its Cards were already on that Board, and now show twice.`;
}

/** The List that takes the focus when one leaves its Board: the next in reading order, or the previous. */
export function neighbourList(
  board: Board | undefined,
  listId: Id,
): Id | undefined {
  const ids = board === undefined ? [] : boardListIds(board);
  const at = ids.indexOf(listId);
  return at < 0 ? undefined : (ids[at + 1] ?? ids[at - 1]);
}
