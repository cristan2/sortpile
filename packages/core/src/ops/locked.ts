import { cardTitle } from "../model/item.ts";
import type { State } from "../model/state.ts";
import type { Card } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import type { RestorePatch } from "./operation.ts";

/**
 * Refuses an operation that changed a Board that was locked before it (§3.6): the Board's name, its
 * Columns and Lists, or its Cards. Checked on what changed rather than per operation, so that one that
 * reaches the Board from elsewhere (deleting an Item or a Source, a List moved there) is refused too.
 * What only chooses how the Board shows (compact, simple, prices, the filter, its hidden Piles), its
 * Default Pile, its colour and the lock itself may change.
 */
export function checkLockedBoards(
  before: State,
  after: State,
  changed: RestorePatch,
): void {
  const refuseIfLocked = (boardId: string | undefined): void => {
    const board = boardId === undefined ? undefined : before.boards[boardId];
    if (board?.locked !== true) return;
    throw new OperationError(
      "locked",
      `The Board “${board.name}” is locked, and this would change it. Unlock it first.`,
    );
  };
  for (const id of Object.keys(changed.boards ?? {})) {
    const next = after.boards[id];
    const old = before.boards[id];
    if (next?.name !== old?.name || next?.columns !== old?.columns)
      refuseIfLocked(id);
  }
  // A new List or Card needs no check of its own: its Board's Columns or its List changed too.
  for (const id of Object.keys(changed.lists ?? {}))
    refuseIfLocked(before.lists[id]?.boardId);
  for (const id of Object.keys(changed.cards ?? {})) {
    const old = before.cards[id];
    if (old !== undefined && !onlyKeepsTitle(before, after, old))
      refuseIfLocked(before.lists[old.listId]?.boardId);
  }
}

/**
 * Whether a Card changed only to go on showing the same title. A Plain-text Item given a Target URL loses
 * its text, which its Cards on every Board take as their title override (§3.3).
 */
function onlyKeepsTitle(before: State, after: State, old: Card): boolean {
  const next = after.cards[old.id];
  const oldItem = before.items[old.itemId];
  const nextItem = next && after.items[next.itemId];
  return (
    nextItem !== undefined &&
    oldItem !== undefined &&
    oldItem.text !== undefined &&
    nextItem.text === undefined &&
    old.titleOverride === undefined &&
    next!.listId === old.listId &&
    next!.itemId === old.itemId &&
    next!.note === old.note &&
    next!.color === old.color &&
    next!.checked === old.checked &&
    cardTitle(next!, nextItem) === cardTitle(old, oldItem)
  );
}
