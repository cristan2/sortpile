<script lang="ts">
  import type { Board } from "@sortpile/core";
  import { getInspector } from "../debug.ts";
  import { getStore } from "../state/store.svelte.ts";
  import MainMenu from "./MainMenu.svelte";
  import InlineEdit from "./InlineEdit.svelte";
  import SearchBox from "./SearchBox.svelte";

  /** The top bar of §7.1: the main menu, the Board name, the text search, and the compact and Show prices toggles. */
  let { board, onhelp }: { board: Board | undefined; onhelp: () => void } =
    $props();

  const store = getStore();
  const inspector = getInspector();
  let searchBox: SearchBox | undefined = $state();

  export function focusSearch(): void {
    searchBox?.focus();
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
    <div class="search">
      <SearchBox
        bind:this={searchBox}
        bind:value={() => store.search, (query) => store.setSearch(query)}
        label="Search cards"
        keyshortcuts="/"
        placeholder="Search in lists ( / )"
        leaveOnEscape
      />
    </div>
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
