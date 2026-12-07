<script lang="ts">
  import type { Board } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";
  import BoardsMenu from "./BoardsMenu.svelte";
  import InlineEdit from "./InlineEdit.svelte";

  /** The top bar of §7.1: the boards menu, the Board name and the compact toggle. B4b adds search. */
  let { board }: { board: Board | undefined } = $props();

  const store = getStore();
</script>

<header class="top-bar">
  <BoardsMenu />
  {#if board !== undefined}
    <h1 class="board-name">
      <InlineEdit
        value={board.name}
        label="Board name"
        onsave={(name) =>
          store.do({ kind: "renameBoard", boardId: board.id, name })}
      />
    </h1>
    <label class="compact">
      <input
        type="checkbox"
        checked={board.compact}
        onchange={(event) =>
          store.do({
            kind: "setBoardCompact",
            boardId: board.id,
            compact: event.currentTarget.checked,
          })}
      />
      Compact
    </label>
  {/if}
</header>

<style>
  .top-bar {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--top-bar-height);
    padding-inline: var(--space-3);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .board-name {
    min-width: 0;
    font-size: var(--font-size-title);
  }

  .compact {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-inline-start: auto;
    color: var(--color-text-muted);
  }
</style>
