// Where a page handed over by another program goes (SPEC §18.3, §18.6, §18.7).
import { placingCardOfUrl } from "../model/placement.ts";
import type { State } from "../model/state.ts";
import type { Id } from "../model/types.ts";
import type { AddPageOperation } from "./operation.ts";

/** What an `addPage` operation does with its page. */
export type PageOutcome =
  /** A Card at the end of this List. */
  | { readonly kind: "list"; readonly listId: Id }
  /** A Card on a new List of this Board. */
  | { readonly kind: "new-list"; readonly boardId: Id; readonly title: string }
  /**
   * No Card. `refused` says why the destination asked for can't take one (§18.7): its List or Board is gone,
   * or the Board is locked. Missing when none was asked for.
   */
  | { readonly kind: "my-pile"; readonly refused?: "gone" | "locked" }
  /**
   * Nothing is added (§18.6): this Card, on this List, already places the page's Item or a Duplicate on the
   * destination's Board.
   */
  | {
      readonly kind: "already-placed";
      readonly cardId: Id;
      readonly listId: Id;
    }
  /** Nothing is added (§18.3): the page was handed over before, and its Item is there. */
  | { readonly kind: "repeated" };

/**
 * What `addPage` will do with a page in this State. The operation follows it, so a caller that asks right
 * before applying can tell the user where the page went. A page already on a locked Board counts as already
 * there: a second Item in My pile would be a Duplicate nobody asked for.
 */
export function pageOutcome(state: State, op: AddPageOperation): PageOutcome {
  if (Object.hasOwn(state.items, op.id)) return { kind: "repeated" };
  const { destination } = op;
  if (destination === undefined) return { kind: "my-pile" };
  const boardId =
    "listId" in destination
      ? ownRecord(state.lists, destination.listId)?.boardId
      : destination.boardId;
  const board =
    boardId === undefined ? undefined : ownRecord(state.boards, boardId);
  if (board === undefined) return { kind: "my-pile", refused: "gone" };
  const card = placingCardOfUrl(state, board, op.targetUrl);
  if (card !== undefined)
    return { kind: "already-placed", cardId: card.id, listId: card.listId };
  if (board.locked === true) return { kind: "my-pile", refused: "locked" };
  return "listId" in destination
    ? { kind: "list", listId: destination.listId }
    : {
        kind: "new-list",
        boardId: board.id,
        title: destination.newListTitle,
      };
}

function ownRecord<T>(records: Readonly<Record<Id, T>>, id: Id): T | undefined {
  return Object.hasOwn(records, id) ? records[id] : undefined;
}
