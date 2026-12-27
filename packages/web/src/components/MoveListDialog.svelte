<script lang="ts">
  import type { Id, List } from "@sortpile/core";
  import { displayName } from "../names.ts";
  import { otherBoards } from "../state/listToBoard.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * "Move to another board…" of the List menu (§3.2): the other Boards, one button each. A click on one
   * closes the dialog and gives it to `onpick`; Cancel and Esc change nothing.
   */
  let {
    list,
    onpick,
    onclose,
  }: {
    list: List;
    onpick: (boardId: Id) => void;
    onclose: () => void;
  } = $props();

  const store = getStore();
  const id = $props.id();
  const boards = $derived(otherBoards(store.state, list));
  let dialog: HTMLDialogElement;

  // Closing it, rather than removing it, hands the focus back to the menu.
  function close(): void {
    dialog.close();
    onclose();
  }

  function pick(boardId: Id): void {
    close();
    onpick(boardId);
  }
</script>

<dialog
  bind:this={dialog}
  {@attach (node: HTMLDialogElement) => node.showModal()}
  aria-labelledby="{id}-heading"
  {onclose}
>
  <h2 id="{id}-heading">Move “{displayName(list.title)}” to</h2>
  <ul>
    {#each boards as board (board.id)}
      <li>
        <button onclick={() => pick(board.id)}>
          {displayName(board.name)}
        </button>
      </li>
    {/each}
  </ul>
  <div class="dialog-buttons">
    <button onclick={close}>Cancel</button>
  </div>
</dialog>

<style>
  h2 {
    overflow-wrap: anywhere;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: var(--space-3) 0;
    padding: 0;
    list-style: none;
  }

  li button {
    width: 100%;
    text-align: left;
    overflow-wrap: anywhere;
  }
</style>
