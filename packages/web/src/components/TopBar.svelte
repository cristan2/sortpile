<script lang="ts">
  import {
    boardItems,
    isCustomCardColor,
    knownFilterFields,
    type Board,
    type CardColor,
    type Filter,
    type Id,
  } from "@sortpile/core";
  import { colorStyle } from "../colorStyle.ts";
  import { getInspector } from "../debug.ts";
  import { commandKeyName } from "../keyboard.ts";
  import { displayName } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";
  import FilterButton from "./FilterButton.svelte";
  import FilterChips from "./FilterChips.svelte";
  import MainMenu from "./MainMenu.svelte";
  import InlineEdit from "./InlineEdit.svelte";
  import Logo from "./Logo.svelte";
  import SearchBox from "./SearchBox.svelte";

  /**
   * The top bar of §7.1: the logo, the main menu, the undo and redo buttons (§9), the Board name and its
   * lock (§3.6), the text search with the Board's filter beside it, and the Compact view, Simple view and
   * Show prices toggles; under it, the active filters' chips (§10.2). The Board colour fills it (§7.7).
   */
  let { board, onhelp }: { board: Board | undefined; onhelp: () => void } =
    $props();

  const store = getStore();
  const inspector = getInspector();
  const ctrl = commandKeyName(navigator.platform);
  let searchBox: SearchBox | undefined = $state();

  const filter: Filter = $derived(board?.filter ?? null);
  const knownFields = $derived(
    knownFilterFields(
      board === undefined ? [] : boardItems(store.state, board),
      store.state.sources,
    ),
  );
  /** A colour picked in a Board's settings, which shows before it is saved. */
  let colorPreview = $state.raw<{
    boardId: Id;
    color: CardColor | null;
  } | null>(null);
  const color = $derived(
    colorPreview !== null && colorPreview.boardId === board?.id
      ? colorPreview.color
      : (board?.color ?? null),
  );
  let filterButton: FilterButton | undefined = $state();
  let header: HTMLElement | undefined = $state();

  function setFilter(changed: Filter, step?: object): void {
    if (board === undefined) return;
    store.do(
      { kind: "setBoardFilter", boardId: board.id, filter: changed },
      step,
    );
  }

  /**
   * The Filter button is gone. A locked Board's name takes no focus, so its lock does. Not the search box:
   * Ctrl+Z would be the field's own there.
   */
  function focusName(): void {
    header
      ?.querySelector<HTMLElement>(".board-name button.name, .lock")
      ?.focus();
  }

  export function focusSearch(): void {
    searchBox?.focus();
  }
</script>

<header
  class="top-bar"
  class:colored={color !== null}
  class:custom={isCustomCardColor(color)}
  style={colorStyle("board", color)}
  bind:this={header}
>
  <div class="first-line">
    <span class="brand"><Logo /></span>
    <MainMenu {onhelp} onpreviewcolor={(preview) => (colorPreview = preview)} />
    <!-- With no Board open too, so that deleting the last one can be undone. `aria-disabled`, not `disabled`,
         which would drop the focus of the button that just took the last step back. So a press with nothing to
         do is ignored here: the store's undo and redo would still clear its notice. -->
    <div class="history">
      <button
        aria-label="Undo"
        aria-disabled={!store.canUndo}
        title="Undo ({ctrl}+Z)"
        onclick={() => store.canUndo && store.undo()}
      >
        ↶
      </button>
      <button
        aria-label="Redo"
        aria-disabled={!store.canRedo}
        title="Redo ({ctrl}+Y)"
        onclick={() => store.canRedo && store.redo()}
      >
        ↷
      </button>
    </div>
    {#if board !== undefined}
      <h1 class="board-name">
        <InlineEdit
          value={board.name}
          label="Board name"
          locked={board.locked === true}
          onsave={(name) =>
            store.do({ kind: "renameBoard", boardId: board.id, name })}
        />
      </h1>
      <button
        class="lock"
        aria-label="Lock board"
        aria-pressed={board.locked === true}
        title={board.locked
          ? "This board is locked: its lists and cards can't change. Click to unlock"
          : "Lock this board, so that its lists and cards can't change by accident"}
        onclick={() =>
          store.do({
            kind: "setBoardLocked",
            boardId: board.id,
            locked: !board.locked,
          })}
      >
        {board.locked ? "🔒" : "🔓"}
        <span class="lock-word">{board.locked ? "Locked" : "Lock"}</span>
      </button>
    {/if}
  </div>
  {#if board !== undefined}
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
    <!-- Another Board gets a dropdown of its own, closed. -->
    {#key board.id}
      <FilterButton
        bind:this={filterButton}
        of={displayName(board.name)}
        {filter}
        known={knownFields}
        onchange={setFilter}
        ongone={focusName}
      />
    {/key}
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
      <span>Compact <span class="toggle-word">view</span></span>
    </label>
    <label class="toggle">
      <input
        type="checkbox"
        checked={board.simple === true}
        onchange={(event) =>
          store.do({
            kind: "setBoardSimple",
            boardId: board.id,
            simple: event.currentTarget.checked,
          })}
      />
      <span>Simple <span class="toggle-word">view</span></span>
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
      <span>
        <span class="toggle-word">Show</span> <span class="prices">prices</span>
      </span>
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
{#if filter !== null}
  <div class="filters">
    <FilterChips
      {filter}
      onchange={setFilter}
      oncleared={() => filterButton?.focus()}
    />
  </div>
{/if}

<style>
  .top-bar {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--top-bar-height);
    padding-inline: var(--space-3);
    border-bottom: 1px solid var(--color-border);
    background: var(--board-bg, var(--color-surface));
  }

  /* The logo could vanish into the Board colour, so it takes the text's, as on a Pile colour. */
  .colored .brand {
    color: inherit;
  }

  .colored .first-line > :global(.menu > button .news-dot) {
    background: currentColor;
  }

  /*
   * A custom colour: what sits on the bar itself takes its black or white text. Each is named, as the tokens
   * that a List's header changes would reach the menus and dialogs in the bar. Its other buttons and its fields
   * have a surface of their own.
   */
  .custom .brand,
  .custom .toggle,
  .custom .first-line > :global(.menu > button),
  .custom .board-name :global(.name) {
    color: var(--board-fg);
  }

  /* A hovered one keeps the colour, so a border is its cue. */
  .custom .first-line > :global(.menu > button:hover),
  .custom .board-name :global(button.name:hover) {
    border-color: var(--hover-control-border);
    background: none;
  }

  .custom .toggle input:focus-visible,
  .custom .history button:focus-visible,
  .custom .lock:focus-visible,
  .custom .search :global(input:focus-visible),
  .custom > :global(button:focus-visible),
  .custom .first-line > :global(.menu > button:focus-visible),
  .custom .board-name :global(:focus-visible) {
    outline-color: var(--board-fg);
  }

  /*
   * Only the Board name and the search box give way in a narrow window: the rest would wrap its words. Named
   * one by one, since a `:not()` would be tested on every element of the Board (§14.1).
   */
  .top-bar > :global(:is(.menu, button)),
  .first-line > :global(:is(.menu, button)),
  .history,
  .toggle {
    flex: none;
  }

  /* A box of its own only on a phone. */
  .first-line {
    display: contents;
  }

  .brand {
    flex: none;
    color: var(--color-logo);
  }

  .history {
    display: flex;
    gap: var(--space-1);
  }

  .history button {
    /* Pressed several times in a row: no double-tap zoom. */
    touch-action: manipulation;
  }

  .history button[aria-disabled="true"] {
    opacity: var(--disabled-opacity);
    background: var(--color-surface);
    cursor: default;
  }

  :global([data-phone]) .history button {
    min-width: var(--phone-button-size);
    min-height: var(--phone-button-size);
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

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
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

  /* On a phone the bar takes a second line for what doesn't fit, so that the Board name can be read. */
  :global([data-phone]) .top-bar {
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    padding-block: var(--space-1);
  }

  :global([data-phone]) .search {
    flex: 1 1 var(--phone-search-width);
  }

  /*
   * The menu, undo and redo, the Board name and the lock stay on one line, the name cut short, and the lock is
   * its padlock alone. The search joins them only where the name keeps enough room to be read.
   */
  :global([data-phone]) .first-line {
    display: flex;
    flex: 1 1 var(--phone-first-line-width);
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    max-width: max-content;
  }

  :global([data-phone]) .lock-word {
    display: none;
  }

  /* The toggles are one word each there, "Compact", "Simple" and "Prices", so that the bar keeps to two lines.
     A screen reader still hears the whole name. */
  :global([data-phone]) .toggle-word {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  :global([data-phone]) .prices {
    display: inline-block;
  }

  :global([data-phone]) .prices::first-letter {
    text-transform: uppercase;
  }
</style>
