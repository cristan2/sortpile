// Where a page goes, and what the user still has to say of it (SPEC §19.3).
import {
  MY_PILE_ID,
  type EntryPointBoard,
  type PageDestination,
} from "@sortpile/core";
import type { Stored } from "./store/store.ts";

/** The choice of no Board, wherever a Board is picked. */
export const NO_BOARD = "No Board, just the Pile";

export type Choice =
  /** Nothing is missing. Without a `destination`, the page goes to My pile alone. */
  | { readonly kind: "chosen"; readonly destination?: PageDestination }
  /** The Board is missing, and its List if it has no default one. */
  | { readonly kind: "ask-board" }
  /** Only the List on this Board is missing. */
  | { readonly kind: "ask-list"; readonly board: EntryPointBoard };

/** What the defaults say. One that was deleted, or whose Board is locked, counts as missing (§19.3.2). */
export function choiceOf({
  defaults,
  boardsCopy,
}: Pick<Stored, "defaults" | "boardsCopy">): Choice {
  const { boardId } = defaults;
  if (boardId === MY_PILE_ID) return { kind: "chosen" };
  const board = boardsCopy?.boards.find(({ id }) => id === boardId);
  return board === undefined || board.locked
    ? { kind: "ask-board" }
    : choiceOnBoard({ defaults }, board);
}

/** The same once the Board is known. */
export function choiceOnBoard(
  { defaults }: Pick<Stored, "defaults">,
  board: EntryPointBoard,
): Choice {
  const listId = Object.hasOwn(defaults.listIds, board.id)
    ? defaults.listIds[board.id]
    : undefined;
  return listId !== undefined && board.lists.some(({ id }) => id === listId)
    ? { kind: "chosen", destination: { listId } }
    : { kind: "ask-list", board };
}
