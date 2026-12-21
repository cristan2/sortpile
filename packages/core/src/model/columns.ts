// Columns (SPEC §3.2, §7.1): a Board's Lists sit in Columns, each holding one or more Lists, top to bottom.
import type { Board, Column, Id } from "./types.ts";

/**
 * A Board's Lists in reading order: Column by Column, left to right, and top to bottom in each. Use it
 * wherever only every List matters (placement, Export, validation), not how they are arranged.
 */
export function boardListIds(board: Board): Id[] {
  return board.columns.flatMap((column) => column.listIds);
}

/** The Column of a Board that holds a List, if any. */
export function columnOfList(board: Board, listId: Id): Column | undefined {
  return board.columns.find((column) => column.listIds.includes(listId));
}
