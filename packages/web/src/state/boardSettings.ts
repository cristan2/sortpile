// What the Board settings (SPEC §7.1) and the commands that choose a Board's Default Pile (§4.9) change.
import {
  boardItems,
  defaultPileId,
  pileIdsInOrder,
  type Board,
  type CardColor,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";

/** The Items that can follow a Board's Default Pile (§4.9): those with a Card on the Board, all in `from`. */
export interface DefaultPileMove {
  readonly from: Id;
  readonly to: Id;
  readonly itemIds: readonly Id[];
}

/**
 * What can move to the Pile that becomes a Board's Default Pile when `pileId` is its own choice, or null for none:
 * the Items on the Board that are in the Pile it replaces. When it replaces none, those in the main default, for a
 * Board whose own was chosen before they moved. Undefined for nothing to move.
 */
export function defaultPileMove(
  state: State,
  board: Board,
  pileId: Id | null,
): DefaultPileMove | undefined {
  const to =
    pileId === null
      ? defaultPileId(state)
      : defaultPileId(state, { defaultPileId: pileId });
  const before = defaultPileId(state, board);
  const from = before === to ? defaultPileId(state) : before;
  if (from === to) return undefined;
  const itemIds = boardItems(state, board)
    .filter((item) => item.ownPileId === from)
    .map((item) => item.id);
  return itemIds.length === 0 ? undefined : { from, to, itemIds };
}

/** What the Board settings hold. */
export interface BoardSettings {
  /** A blank one changes nothing. */
  readonly name: string;
  readonly color: CardColor | null;
  /** The Board's own Default Pile, `null` to follow the main default. */
  readonly pileId: Id | null;
  /** The Piles it doesn't show (§7.2). */
  readonly hiddenPileIds: readonly Id[];
}

export const settingsOf = (board: Board): BoardSettings => ({
  name: board.name,
  color: board.color ?? null,
  pileId: board.defaultPileId ?? null,
  hiddenPileIds: board.hiddenPileIds ?? [],
});

/**
 * The Piles `board` hides once what the user ticked and unticked is done over what it hides by now, or null when that
 * changes nothing. A Pile deleted meanwhile is left out, as the operation refuses it.
 */
function hiddenAfter(
  state: State,
  board: Board,
  before: readonly Id[],
  after: readonly Id[],
): readonly Id[] | null {
  const hides = (pileId: Id) =>
    before.includes(pileId) === after.includes(pileId)
      ? (board.hiddenPileIds ?? []).includes(pileId)
      : after.includes(pileId);
  const hidden = pileIdsInOrder(state).filter(hides);
  const now = new Set(board.hiddenPileIds);
  return hidden.length === now.size && hidden.every((id) => now.has(id))
    ? null
    : hidden;
}

/**
 * One operation for what the user changed since `before`, so that a change made elsewhere meanwhile stays, with the
 * move of the Items if the user wants it. Null for nothing.
 */
export function changeBoard(
  state: State,
  board: Board,
  before: BoardSettings,
  { name, color, pileId, hiddenPileIds }: BoardSettings,
  move: DefaultPileMove | undefined,
): Operation | null {
  const boardId = board.id;
  const typed = name.trim();
  const operations: Operation[] = [];
  if (typed !== "" && typed !== before.name)
    operations.push({ kind: "renameBoard", boardId, name: typed });
  if (color !== before.color)
    operations.push({ kind: "setBoardColor", boardId, color });
  if (pileId !== before.pileId)
    operations.push({ kind: "setBoardDefaultPile", boardId, pileId });
  const pileIds = hiddenAfter(
    state,
    board,
    before.hiddenPileIds,
    hiddenPileIds,
  );
  if (pileIds !== null)
    operations.push({ kind: "setBoardHiddenPiles", boardId, pileIds });
  if (move !== undefined)
    operations.push({
      kind: "moveItemsToPile",
      itemIds: move.itemIds,
      pileId: move.to,
    });
  return operations.length === 0 ? null : { kind: "batch", operations };
}
