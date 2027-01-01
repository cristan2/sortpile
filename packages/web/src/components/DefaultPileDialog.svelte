<script lang="ts">
  import type { Board, Id } from "@sortpile/core";
  import { countOf, displayName } from "../names.ts";
  import {
    changeBoard,
    defaultPileMove,
    settingsOf,
    type DefaultPileMove,
  } from "../state/boardSettings.ts";
  import { pileName } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Choosing a Board's Default Pile from a Pile's menu (§4.9). When Items on the Board are in the Pile it replaces,
   * it asks whether they move too; otherwise the choice is made at once. Either way it is one operation.
   */
  const store = getStore();
  const id = $props.id();

  let dialog: HTMLDialogElement;
  let asking = $state.raw<{
    readonly board: Board;
    readonly pileId: Id | null;
    readonly move: DefaultPileMove;
  }>();

  /** Makes the Pile the Board's own default, or with `null` clears that. */
  export function choose(board: Board, pileId: Id | null): void {
    const move = defaultPileMove(store.state, board, pileId);
    if (move === undefined) apply(board, pileId);
    else {
      asking = { board, pileId, move };
      dialog.showModal();
    }
  }

  function apply(board: Board, pileId: Id | null, move?: DefaultPileMove) {
    const op = changeBoard(board, { ...settingsOf(board), pileId }, move);
    if (op !== null) store.do(op);
  }

  function answer(moves: boolean): void {
    dialog.close();
    if (asking === undefined) return;
    const { board, pileId, move } = asking;
    apply(board, pileId, moves ? move : undefined);
  }

  const nameOf = (pileId: Id) => displayName(pileName(store.state, pileId));
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title">
  {#if asking !== undefined}
    {@const { board, move } = asking}
    {@const items = countOf(move.itemIds.length, "Item")}
    <h2 id="{id}-title">
      Use {nameOf(move.to)} for “{displayName(board.name)}”
    </h2>
    <p>
      What you add to this board will go to {nameOf(move.to)}. {items} already on
      it {move.itemIds.length === 1 ? "is" : "are"} in {nameOf(move.from)}. Move
      {move.itemIds.length === 1 ? "it" : "them"} to {nameOf(move.to)} too? The Cards
      stay where they are.
    </p>
    <div class="dialog-buttons">
      <!-- First, so that it has the focus when the dialog opens. -->
      <button onclick={() => dialog.close()}>Cancel</button>
      <button onclick={() => answer(false)}>
        Leave {move.itemIds.length === 1 ? "it" : "them"} in {nameOf(move.from)}
      </button>
      <button onclick={() => answer(true)}>Move {items}</button>
    </div>
  {/if}
</dialog>
