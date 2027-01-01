// Where a page goes, and what the user still has to say of it (SPEC §19.3).
import {
  defaultPileId,
  MY_PILE_ID,
  type EntryPointBoard,
  type Id,
  type PageDestination,
} from "@sortpile/core";
import type { BoardsCopy, Stored } from "./store/store.ts";

/** The choice of no Board, wherever a Board is picked. */
export const NO_BOARD = "No Board, just the Pile";

/** An Own pile of sortpile's, by the copied names. */
export type PileName = NonNullable<BoardsCopy["piles"]>[number];

/** The only Pile known before sortpile was open, or of one from before it had others (§19.4.3). */
const MY_PILE: PileName = { id: MY_PILE_ID, name: "My pile" };

/** The Piles a page can go to. */
export const pilesOf = (copy: BoardsCopy | undefined): readonly PileName[] =>
  copy?.piles ?? [MY_PILE];

/**
 * The Pile a page goes to (§19.3.4): the one `picked` for it, or else the Default Pile of its Board, or the main
 * default with no Board. The same rule as sortpile's, which decides: the names here may be old.
 */
export function pileFor(
  copy: BoardsCopy | undefined,
  board: EntryPointBoard | undefined,
  picked: Id | undefined,
): PileName {
  const all = pilesOf(copy);
  const byId = (id: Id | undefined) => all.find((pile) => pile.id === id);
  const main = copy?.defaultPileId;
  const id = defaultPileId(
    {
      piles: Object.fromEntries(all.map((pile) => [pile.id, pile])),
      settings: main === undefined ? {} : { defaultPileId: main },
    },
    board,
  );
  return byId(picked) ?? byId(id) ?? MY_PILE;
}

export type Choice =
  /** Nothing is missing. Without a `destination`, the page goes to its Pile alone. */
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
