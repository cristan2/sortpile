<script lang="ts">
  import type { Board, Id } from "@sortpile/core";
  import { tick } from "svelte";
  import { firstShown } from "../drag/geometry.ts";
  import type { Side } from "../drag/types.ts";
  import { moveShortcut, type Direction } from "../keyboard.ts";
  import {
    focusRow,
    placeInRows,
    rowBeside,
    rowBeyond,
    rowOf,
    shownCardIds,
  } from "../shownRows.ts";
  import {
    moveToEnd,
    moveWithinList,
    targetLists,
    type MoveSource,
  } from "../state/cardMoves.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ListChooser from "./ListChooser.svelte";

  /**
   * Moves Cards and Pile Items without dropping them: by the keyboard (§7.5) or by a flick (§8.11). It
   * handles the keys once, for every Card and Pile row: a handler on each would cost the Board render time
   * (§14.1). It renders only the popup that asks which List. During a drag the keys never get here: the drag takes them (§8.7).
   */
  let { board }: { board: Board | undefined } = $props();

  const store = getStore();
  let chooser: ListChooser;

  /** Acts on a key pressed anywhere on the Board or in the Piles panel. */
  export function handleKey(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    const row = rowOf(event.target);
    const shortcut = row && moveShortcut(event);
    if (row === null || shortcut === null) return;
    // Even where it does nothing, such as at a List's end, so that nothing scrolls instead.
    event.preventDefault();
    const { moves, direction } = shortcut;
    if (moves === "focus") moveFocus(row, direction);
    else if (direction === "up" || direction === "down")
      void moveInList(row, direction === "up" ? -1 : 1);
    // A key held down would send a whole Pile over before it is let go.
    else if (!event.repeat)
      void moveSideways(row, direction, board?.columns[0]?.id);
  }

  /**
   * Moves a Card or Pile row that a finger flicked (§8.11). An Item starts from the first Column in view, as
   * a phone's Board is often scrolled. The focus stays where it was, as after a drop: giving it to the next
   * Card would scroll the Board to it, and highlight it for a next key that a phone doesn't have.
   */
  export async function flick(row: HTMLElement, side: Side): Promise<void> {
    await moveSideways(row, side, columnInView(), true);
  }

  /** The leftmost Column that shows whole or, when none does, the one that shows most. */
  function columnInView(): Id | undefined {
    const element = document.querySelector(".board");
    if (element === null) return undefined;
    const columns = [
      ...element.querySelectorAll<HTMLElement>(":scope > .column"),
    ];
    const at = firstShown(
      columns.map((column) => column.getBoundingClientRect()),
      element.getBoundingClientRect(),
    );
    return at === undefined ? undefined : columns[at]?.dataset["dragId"];
  }

  function moveFocus(row: HTMLElement, direction: Direction): void {
    const next =
      direction === "up" || direction === "down"
        ? rowBeyond(row, direction === "up" ? -1 : 1)
        : rowBeside(row, direction);
    if (next !== undefined) focusRow(next);
  }

  /** Moves a Card past the next one shown in its List, and it keeps the focus. A Pile's order isn't the user's. */
  async function moveInList(row: HTMLElement, step: -1 | 1): Promise<void> {
    const { cardId } = row.dataset;
    if (cardId === undefined || store.boardLocked) return;
    const op = moveWithinList(store.state, cardId, shownCardIds(row), step);
    if (op === null || store.do(op) === undefined) return;
    // The browser takes the focus from an element that changes places.
    await tick();
    focusRow(row);
  }

  /** `itemColumnId` is the Column that a Pile Item goes to. */
  async function moveSideways(
    row: HTMLElement,
    side: Side,
    itemColumnId: Id | undefined,
    flicked = false,
  ): Promise<void> {
    const { cardId, itemId } = row.dataset;
    if (board === undefined) return;
    if (cardId !== undefined) {
      const listId = store.state.cards[cardId]?.listId;
      if (listId === undefined) return;
      const lists = targetLists(board, { kind: "card", listId }, side);
      await send({ kind: "card", cardId }, lists, row, flicked);
    } else if (itemId !== undefined && itemColumnId !== undefined) {
      const start = { kind: "item", columnId: itemColumnId } as const;
      const lists = targetLists(board, start, side);
      await send({ kind: "item", itemId }, lists, row, flicked);
    }
  }

  /**
   * Moves a Card or an Item, shown by `row`, to the end of one of `listIds`, asking which when there are
   * several. The next Card or row takes the focus, unless it was `flicked`. Does nothing with no List, on a
   * locked Board (§3.6), or for a Placed Item (§3.4).
   */
  async function send(
    source: MoveSource,
    listIds: readonly Id[],
    row: HTMLElement,
    flicked: boolean,
  ): Promise<void> {
    const [first] = listIds;
    // Asked before the popup opens, not only when a List is picked. The answer is the same for each List.
    if (
      first === undefined ||
      !store.canDrag(source) ||
      moveToEnd(store.state, source, first) === null
    )
      return;
    const listId =
      listIds.length === 1 ? first : await chooser.ask(row, listIds, !flicked);
    if (listId === undefined) return;
    const op = moveToEnd(store.state, source, listId);
    if (op === null) return;
    const focusNext = placeInRows(row);
    if (store.do(op) === undefined || flicked) return;
    await tick();
    focusNext();
  }

  /**
   * The focus went to another Card or row than the one a Placed row found (§7.2), whose highlight then ends:
   * only the one that the next key acts on is highlighted.
   */
  export function handleFocus(event: FocusEvent): void {
    const found = store.foundCardId;
    const row = found === null ? null : rowOf(event.target);
    if (row !== null && row.dataset["cardId"] !== found) store.clearFoundCard();
  }
</script>

<ListChooser bind:this={chooser} />
