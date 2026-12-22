<script lang="ts">
  import type { Board } from "@sortpile/core";
  import { getInspector } from "../debug.ts";
  import { getStore } from "../state/store.svelte.ts";
  import MainMenu from "./MainMenu.svelte";
  import InlineEdit from "./InlineEdit.svelte";

  /** The top bar of §7.1: the main menu, the Board name, the text search, and the compact and Show prices toggles. */
  let { board, onhelp }: { board: Board | undefined; onhelp: () => void } =
    $props();

  const store = getStore();
  const inspector = getInspector();
  let searchInput: HTMLInputElement | undefined = $state();

  export function focusSearch(): void {
    searchInput?.focus();
    searchInput?.select();
  }

  function onsearchkeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    store.clearSearch();
    searchInput?.blur();
  }
</script>

<header class="top-bar">
  <MainMenu {onhelp} />
  {#if board !== undefined}
    <h1 class="board-name">
      <InlineEdit
        value={board.name}
        label="Board name"
        onsave={(name) =>
          store.do({ kind: "renameBoard", boardId: board.id, name })}
      />
    </h1>
    <input
      bind:this={searchInput}
      value={store.search}
      oninput={(event) => store.setSearch(event.currentTarget.value)}
      class="search"
      type="search"
      aria-label="Search cards"
      aria-keyshortcuts="/"
      placeholder="Search in lists ( / )"
      onkeydown={onsearchkeydown}
    />
    <label class="toggle">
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
    <label class="toggle">
      <input
        type="checkbox"
        checked={board.showPrices}
        onchange={(event) =>
          store.do({
            kind: "setBoardShowPrices",
            boardId: board.id,
            showPrices: event.currentTarget.checked,
          })}
      />
      Show prices
    </label>
  {/if}
  {#if inspector !== undefined}
    <button
      class="inspector-toggle"
      class:alone={board === undefined}
      aria-expanded={inspector.open}
      onclick={() => inspector.toggle()}
    >
      Inspector
    </button>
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

  .search {
    width: var(--search-width);
    min-width: 0;
    margin-inline-start: auto;
  }

  /* Without a Board there is no search box to push it right. */
  .inspector-toggle.alone {
    margin-inline-start: auto;
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }
</style>
