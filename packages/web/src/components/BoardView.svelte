<script lang="ts">
  import type { Board } from "@sortpile/core";
  import { getDrag } from "../drag/context.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ListView from "./ListView.svelte";
  import TextField from "./TextField.svelte";

  /** The open Board: its Lists side by side, scrolling horizontally, and the "add list" control (§3.2, §7.1). */
  let { board }: { board: Board } = $props();

  const store = getStore();
  const drag = getDrag();
  const lists = $derived(
    board.listIds.flatMap((id) => store.state.lists[id] ?? []),
  );

  let adding = $state(false);
</script>

<!-- The drag layer goes in here, so that a ghost keeps the compact face (data-drag-host). -->
<div
  class="board"
  class:compact={board.compact}
  data-drag-host
  use:drag.dropzone={{
    target: { kind: "board", boardId: board.id },
    accepts: ["list"],
    axis: "horizontal",
  }}
  use:drag.autoscroll={{ axis: "horizontal" }}
>
  {#each lists as list (list.id)}
    <ListView {list} />
  {/each}
  <div class="add-list">
    {#if lists.length === 0 && !adding}
      <p class="empty">This board has no lists yet.</p>
    {/if}
    {#if adding}
      <TextField
        label="New list title"
        placeholder="List title"
        stayOpen
        onsubmit={(title) =>
          store.do({ kind: "addList", boardId: board.id, title })}
        oncancel={() => (adding = false)}
      />
    {:else}
      <button onclick={() => (adding = true)}>+ Add list</button>
    {/if}
  </div>
</div>

<style>
  .board {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    box-sizing: border-box;
    height: 100%;
    padding: var(--space-3);
    overflow-x: auto;
  }

  .add-list {
    flex: none;
    width: var(--list-width);
  }

  .empty {
    margin: 0 0 var(--space-3);
    color: var(--color-text-muted);
  }
</style>
