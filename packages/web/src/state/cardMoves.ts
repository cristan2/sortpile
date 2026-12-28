import {
  placingCard,
  type Board,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import type { DragSource } from "../drag/types.ts";
import { dropOperation } from "./drops.ts";

/** A Card or a Pile's Item, moved without a drag (§7.5). */
export type MoveSource = Extract<DragSource, { kind: "card" | "item" }>;

export type Side = "left" | "right";

/**
 * Where a move sideways starts: at the List that holds the Card, or, for an Item, which has no place on the
 * Board, just left of a Column: the first one from the keyboard.
 */
export type MoveStart =
  | { readonly kind: "card"; readonly listId: Id }
  | { readonly kind: "item"; readonly columnId: Id };

/**
 * The Lists a move sideways can end in, top to bottom: those of the Column on that side. None where there is
 * no such Column; with several, the user picks one.
 */
export function targetLists(
  board: Board,
  start: MoveStart,
  side: Side,
): readonly Id[] {
  const { columns } = board;
  if (start.kind === "item") {
    if (side === "left") return [];
    return columns.find(({ id }) => id === start.columnId)?.listIds ?? [];
  }
  const at = columns.findIndex(({ listIds }) => listIds.includes(start.listId));
  if (at < 0) return [];
  return columns[side === "left" ? at - 1 : at + 1]?.listIds ?? [];
}

/**
 * The operation that puts a Card or an Item at the end of a List, or null when it makes none: a target that
 * is gone, or an Item that is Placed on the Board (§3.4).
 */
export function moveToEnd(
  state: State,
  source: MoveSource,
  listId: Id,
): Operation | null {
  const list = state.lists[listId];
  if (list === undefined) return null;
  if (
    source.kind === "item" &&
    (state.items[source.itemId] === undefined ||
      placingCard(state, state.boards[list.boardId], source.itemId) !==
        undefined)
  )
    return null;
  return dropOperation(state, {
    source,
    target: { kind: "list", listId },
    gap: list.cardIds.length,
    shownIds: list.cardIds,
  });
}

/**
 * The operation that moves a Card past the next one shown above (`step` -1) or below it in its List, or null
 * at the List's ends. `shownIds` are the Cards that the search and the filter leave, as in a drop.
 */
export function moveWithinList(
  state: State,
  cardId: Id,
  shownIds: readonly Id[],
  step: -1 | 1,
): Operation | null {
  const card = state.cards[cardId];
  const at = shownIds.indexOf(cardId);
  if (card === undefined || at < 0 || shownIds[at + step] === undefined)
    return null;
  return dropOperation(state, {
    source: { kind: "card", cardId },
    target: { kind: "list", listId: card.listId },
    // The gap on the far side of that Card.
    gap: step < 0 ? at - 1 : at + 2,
    shownIds,
  });
}
