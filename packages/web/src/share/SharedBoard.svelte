<script lang="ts">
  import { boardItems, knownFilterFields, type Filter } from "@sortpile/core";
  import { onDestroy } from "svelte";
  import BoardView from "../components/BoardView.svelte";
  import CardMoves from "../components/CardMoves.svelte";
  import FilterButton from "../components/FilterButton.svelte";
  import FilterChips from "../components/FilterChips.svelte";
  import SearchBox from "../components/SearchBox.svelte";
  import { setDrag } from "../drag/context.ts";
  import { DragController } from "../drag/controller.ts";
  import { isSearchShortcut } from "../keyboard.ts";
  import { displayName } from "../names.ts";
  import { setStore, type AppStore } from "../state/store.svelte.ts";

  /**
   * The Board of a Share link (§13.4.2), shown by the app's own components as a Locked one, with what a
   * viewer can do in place of the top bar: search, filter, Compact view and Simple view. What they
   * change stays in `store`, which keeps nothing.
   */
  let { store }: { store: AppStore } = $props();
  // A page opens one copy, so the store is never replaced.
  // svelte-ignore state_referenced_locally
  setStore(store);

  // The components register with a drag controller, and here nothing can be dragged.
  const drag = new DragController(
    () => {},
    () => false,
    () => {},
  );
  setDrag(drag);
  onDestroy(() => drag.destroy());

  const board = $derived(
    store.state.boards[store.state.settings.activeBoardId!]!,
  );
  const name = $derived(displayName(board.name));
  const known = $derived(
    knownFilterFields(boardItems(store.state, board), store.state.sources),
  );

  let searchBox: SearchBox;
  let filterButton: FilterButton;
  let cardMoves: CardMoves;

  function setFilter(filter: Filter): void {
    store.do({ kind: "setBoardFilter", boardId: board.id, filter });
  }

  function onkeydown(event: KeyboardEvent): void {
    if (!isSearchShortcut(event)) return;
    event.preventDefault();
    searchBox.focus();
  }
</script>

<svelte:window {onkeydown} />

<header>
  <h1 title={name}>{name}</h1>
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
  <FilterButton
    bind:this={filterButton}
    of={name}
    filter={board.filter}
    {known}
    onchange={setFilter}
    ongone={() => searchBox.focus()}
  />
  <label>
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
  <label>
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
</header>
{#if board.filter !== null}
  <div class="filters">
    <FilterChips
      filter={board.filter}
      onchange={setFilter}
      oncleared={() => filterButton.focus()}
    />
  </div>
{/if}
<!-- The arrow keys take the focus from Card to Card, as on any Locked Board (§7.5). -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main onkeydown={(event) => cardMoves.handleKey(event)}>
  <BoardView {board} />
</main>
<CardMoves bind:this={cardMoves} {board} />

<style>
  header,
  .filters {
    display: flex;
    flex: none;
    align-items: center;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  header {
    gap: var(--space-1) var(--space-3);
    min-height: var(--top-bar-height);
    padding: var(--space-1) var(--space-3);
  }

  .filters,
  :global([data-phone]) header {
    flex-wrap: wrap;
  }

  .filters {
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
  }

  /* Takes the room the controls leave. On a phone it has the first line alone when that is too little to read it. */
  h1 {
    flex: 1 1 var(--phone-first-line-width);
    min-width: 0;
    overflow: hidden;
    font-size: var(--font-size-title);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Only the name and the search give way in a narrow window, as in the app's top bar. */
  header > :global(button) {
    flex: none;
  }

  .search {
    flex: 0 1 var(--search-width);
    min-width: 0;
  }

  :global([data-phone]) .search {
    flex: 1 1 var(--phone-search-width);
  }

  label {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }

  main {
    flex: 1;
    min-height: 0;
  }

  /* A copy says nothing of Piles (§13.1.4), so its Cards have no Pile marks and don't name any. */
  main :global(.card .piles) {
    display: none;
  }
</style>
