<script lang="ts">
  import type { Board, Filter, Id } from "@sortpile/core";
  import {
    MY_PILE_ID,
    NO_OPEN_PILE_ID,
    PILES_WIDTH_DEFAULT,
    PILES_WIDTH_MAX,
    PILES_WIDTH_MIN,
    knownFilterFields,
    placedItemIds,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { getDrag } from "../drag/context.ts";
  import { reorderShortcut } from "../keyboard.ts";
  import { phone } from "../phone.ts";
  import {
    PILES_STACKED_MAX_WIDTH,
    STACKED_FACE_CLASS,
  } from "../stackedFace.ts";
  import { getStore } from "../state/store.svelte.ts";
  import { dragEdge, keyedWidth } from "../panelResize.ts";
  import { movePileTo } from "../state/drops.ts";
  import { piles, shownPiles } from "../state/piles.ts";
  import { sourceAdapters } from "../sources/adapters.ts";
  import ChoosePiles from "./ChoosePiles.svelte";
  import ConfirmRefreshDialog from "./ConfirmRefreshDialog.svelte";
  import DefaultPileDialog from "./DefaultPileDialog.svelte";
  import DeletePileDialog from "./DeletePileDialog.svelte";
  import DeleteSourceDialog from "./DeleteSourceDialog.svelte";
  import FilterButton from "./FilterButton.svelte";
  import FilterChips from "./FilterChips.svelte";
  import PilesSearchResults from "./PilesSearchResults.svelte";
  import SearchBox from "./SearchBox.svelte";
  import PileView from "./PileView.svelte";
  import SourceDialog from "./SourceDialog.svelte";
  import TextField from "./TextField.svelte";

  /**
   * The Piles panel of §7.2, left of the Board: a header row per Pile, and the Items of the one open
   * Pile. A Pile drags by its header row to reorder (§8.5), or moves with Alt+↑/↓. The panel collapses to a
   * narrow strip. `board` is the current Board, which decides what is placed and which Piles show.
   */
  let { board }: { board: Board | undefined } = $props();

  const store = getStore();
  const drag = getDrag();
  const settings = $derived(store.state.settings);
  /** Every Pile, for what isn't the open Board's to choose, such as "Refresh all". */
  const all = $derived(piles(store.state));
  const shown = $derived(shownPiles(all, board));
  const placed = $derived(placedItemIds(store.state, board));
  /** The stored open Pile, or My pile when none is stored or it is gone; none once it was closed. */
  const storedOpenId: Id | null = $derived(
    settings.openPileId === NO_OPEN_PILE_ID
      ? null
      : all.some((pile) => pile.id === settings.openPileId)
        ? (settings.openPileId as Id)
        : MY_PILE_ID,
  );
  /** The open Pile: none while the open Board hides the stored one, which a Board that shows it opens again. */
  const openId: Id | null = $derived(
    shown.some((pile) => pile.id === storedOpenId) ? storedOpenId : null,
  );

  const shownIds = $derived(shown.map((pile) => pile.id));
  /** One Pile alone has its own search and no other place to go, so the search of all Piles and moving a Pile
   * start at the second one shown. */
  const severalShown = $derived(shown.length > 1);

  /** Not stored: off again on every start (§7.2). */
  let showPlaced = $state(false);

  /** The search of every Pile (§7.2) and its filter (§10.3): never stored, and cleared when another Pile
   * opens or closes, or fewer than two show. The stored open Pile, so that hiding it here clears neither. */
  let query = $state("");
  let filter: Filter = $state.raw(null);
  $effect(() => {
    void storedOpenId;
    void severalShown;
    query = "";
    filter = null;
  });
  /** From the Items of every Pile shown, each counted once, whatever is Placed. */
  const knownFields = $derived(
    knownFilterFields(
      [...new Set(shown.flatMap((pile) => pile.items))],
      store.state.sources,
    ),
  );
  const setFilter = (changed: Filter) => (filter = changed);
  let searchBox: SearchBox | undefined = $state();
  let filterButton: FilterButton | undefined = $state();

  /** What scrolls all the Piles on a phone (§7.2); elsewhere it has no box, and the open Pile scrolls. */
  let scroller: HTMLElement | undefined = $state();

  // On a phone, a Pile that opens or closes changes the height above it, which can take it out of view.
  let lastOpenId: Id | null = null;
  $effect(() => {
    const changedId = openId ?? lastOpenId;
    lastOpenId = openId;
    if (changedId !== null) void showPile(changedId);
  });

  async function showPile(id: Id): Promise<void> {
    await tick();
    const pile = pileElement(id);
    if (!phone.current || scroller === undefined || pile === undefined) return;
    const view = scroller.getBoundingClientRect();
    const { top } = pile.getBoundingClientRect();
    if (top < view.top || top >= view.bottom)
      scroller.scrollTop += top - view.top;
  }

  // A Pile that changes places has its element moved, which scrolls its Items back to the top: whatever
  // moved it (a drag, a key, an undo), the open Pile keeps its scroll position.
  const order = $derived(shownIds.join());
  $effect.pre(() => {
    void order;
    const items = scroller?.querySelector(".items");
    const top = items?.scrollTop ?? 0;
    if (items && top > 0) void tick().then(() => (items.scrollTop = top));
  });

  /** Alt+↑/↓ moves a Pile one place, and its name keeps the focus. */
  async function movePile(event: KeyboardEvent, index: number): Promise<void> {
    const step = reorderShortcut(event, "vertical");
    if (step === null) return;
    event.preventDefault();
    const toIndex = index + step;
    const pile = shown[index];
    const operation =
      pile && movePileTo(store.state, shownIds, pile.id, toIndex);
    if (!operation) return;
    store.do(operation);
    await tick();
    scroller?.children[toIndex]
      ?.querySelector<HTMLElement>("button.header")
      ?.focus();
  }

  /** The open panel's width (§7.1); a collapsed panel ignores it. */
  const width = $derived(settings.pilesPanelWidth ?? PILES_WIDTH_DEFAULT);
  /** Whether the rows show their parts under each other (§7.2). */
  const stacked = $derived(phone.current || width <= PILES_STACKED_MAX_WIDTH);
  let aside: HTMLElement | undefined = $state();

  /** Drags the panel's right edge: the left one stays where it is. */
  function startResize(event: PointerEvent): void {
    if (aside === undefined) return;
    const left = aside.getBoundingClientRect().left;
    dragEdge(event, (x) => store.setPilesPanelWidth(x - left));
  }

  function resizeByKey(event: KeyboardEvent): void {
    const limits = { min: PILES_WIDTH_MIN, max: PILES_WIDTH_MAX };
    const next = keyedWidth(event, width, limits, "ArrowRight");
    if (next !== undefined) store.setPilesPanelWidth(next);
  }

  const hasSources = $derived(Object.keys(store.state.sources).length > 0);

  /** Whether the name of a new Own pile is being typed (§4.9). */
  let naming = $state(false);
  let newPile: HTMLButtonElement | undefined = $state();

  /** Makes the Pile and opens it, ready for its first Item. */
  async function createPile(name: string): Promise<void> {
    naming = false;
    const id = store.do({ kind: "createPile", name })?.createdIds[0];
    if (id === undefined) return;
    // The results of a search would stand in its place.
    query = "";
    filter = null;
    store.openPile(id);
    await tick();
    pileElement(id)?.querySelector<HTMLElement>("textarea")?.focus();
  }

  /** Esc, or Enter with no name, gives the focus back; leaving the field already put it elsewhere. */
  async function cancelNaming(): Promise<void> {
    const leaving = document.activeElement === document.body;
    naming = false;
    if (leaving) return;
    await tick();
    newPile?.focus();
  }

  const pileElement = (id: Id | undefined) =>
    scroller?.children[shownIds.findIndex((shownId) => shownId === id)];

  /** Where the Pile being deleted stands, for the focus to go to the one that takes its place. */
  let deletedIndex = 0;

  function askDelete(id: Id): void {
    deletedIndex = shownIds.indexOf(id);
    deletePileDialog.show(id);
  }

  async function focusAfterDelete(): Promise<void> {
    await tick();
    const index = Math.min(deletedIndex, shownIds.length - 1);
    const next = pileElement(shownIds[index]);
    if (next !== undefined)
      next.querySelector<HTMLElement>("button.header")?.focus();
    // The Board hides all the others.
    else choosePiles?.focus();
  }
  const searching = $derived(
    severalShown && (query.trim() !== "" || filter !== null),
  );
  /** The Piles collapsed in the results, until the text and the filter are both clear (§7.2). Here, not in
   * the results, so that hiding the panel keeps it. */
  let collapsedResults: ReadonlySet<Id> = $derived.by(() => {
    void searching;
    return new Set<Id>();
  });
  /** The Piles whose results show in full, until the text or the filter changes. */
  let fullResults: ReadonlySet<Id> = $derived.by(() => {
    void query;
    void filter;
    return new Set<Id>();
  });
  let choosePiles: ChoosePiles | undefined = $state();
  let sourceDialog: SourceDialog;
  let deleteDialog: DeleteSourceDialog;
  let deletePileDialog: DeletePileDialog;
  let defaultPileDialog: DefaultPileDialog;
  let refreshDialog: ConfirmRefreshDialog;
</script>

<aside
  class={["piles", stacked && STACKED_FACE_CLASS]}
  class:collapsed={!settings.pilesPanelOpen}
  aria-label="Piles"
  style:width={settings.pilesPanelOpen ? `${width}px` : undefined}
  bind:this={aside}
  use:drag.dropzone={{
    target: { kind: "piles" },
    accepts: ["pile"],
    axis: "vertical",
    entries: ".all",
  }}
>
  {#if settings.pilesPanelOpen}
    <button
      class="plain title"
      title="Hide piles"
      aria-expanded="true"
      onclick={() => store.setPilesPanelOpen(false)}
    >
      Piles <span aria-hidden="true">«</span>
    </button>
    <div class="bar">
      {#if hasSources}
        <button
          class="plain"
          disabled={store.refreshing.size > 0}
          onclick={() => store.refreshAll()}
        >
          Refresh all
        </button>
      {/if}
      <label>
        <input type="checkbox" bind:checked={showPlaced} />
        Show placed
      </label>
      {#if board !== undefined}
        <ChoosePiles bind:this={choosePiles} {all} {board} />
      {/if}
    </div>
    {#if severalShown}
      <div class="search">
        <div class="find">
          <SearchBox
            bind:this={searchBox}
            bind:value={query}
            label="Search all piles"
            placeholder="Search all piles…"
          />
        </div>
        <FilterButton
          bind:this={filterButton}
          of="all piles"
          {filter}
          known={knownFields}
          onchange={setFilter}
          ongone={() => searchBox?.focus()}
        />
      </div>
      {#if filter !== null}
        <div class="filters">
          <FilterChips
            {filter}
            onchange={setFilter}
            oncleared={() => filterButton?.focus()}
          />
        </div>
      {/if}
    {/if}
    {#if searching}
      <PilesSearchResults
        all={shown}
        {board}
        {query}
        {filter}
        {placed}
        {showPlaced}
        bind:collapsed={collapsedResults}
        bind:inFull={fullResults}
      />
    {/if}
    {#if shown.length === 0}
      <p class="none">Every pile is hidden on this board.</p>
    {/if}
    <!-- Hidden, not removed, by a search or its filter, so that the open Pile keeps its own search, its
         scroll position, a half-typed add and an upload's note. -->
    <div
      class="all"
      class:hidden={searching}
      bind:this={scroller}
      use:drag.autoscroll={{ axis: "vertical" }}
    >
      {#each shown as pile, index (pile.id)}
        <PileView
          {pile}
          {board}
          {placed}
          {showPlaced}
          open={pile.id === openId}
          movable={severalShown}
          loading={store.loading.get(pile.id)}
          onopen={() => store.openPile(pile.id)}
          onclose={() => store.closePile()}
          onheaderkeydown={(event) => movePile(event, index)}
          onhide={board !== undefined && all.length > 1
            ? () => choosePiles?.hide(pile.id)
            : undefined}
          onsettings={(source) => sourceDialog.edit(source)}
          ondeletesource={(source) => deleteDialog.show(source)}
          ondeletepile={() => askDelete(pile.id)}
          onboarddefault={(pileId) =>
            board && defaultPileDialog.choose(board, pileId)}
          onexport={(upload) => sourceDialog.addFromExport(upload)}
          onchooserefresh={(choices) => refreshDialog.ask(choices)}
        />
      {/each}
    </div>
    <div class="create-piles">
      {#if naming}
        <TextField
          label="New pile name"
          placeholder="Pile name"
          onsubmit={createPile}
          oncancel={cancelNaming}
        />
      {:else}
        <button
          bind:this={newPile}
          class="plain create"
          title="Make a pile you fill by hand"
          onclick={() => (naming = true)}
        >
          + New pile
        </button>
      {/if}
      {#if sourceAdapters.length > 0}
        <button class="plain create" onclick={() => sourceDialog.add()}>
          + Create pile from source
        </button>
      {/if}
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize piles panel"
      aria-valuemin={PILES_WIDTH_MIN}
      aria-valuemax={PILES_WIDTH_MAX}
      aria-valuenow={width}
      tabindex="0"
      title="Drag to resize; double-click to reset"
      onpointerdown={startResize}
      onkeydown={resizeByKey}
      ondblclick={() => store.setPilesPanelWidth(PILES_WIDTH_DEFAULT)}
    ></div>
  {:else}
    <!-- The whole strip is the button, so a click anywhere on it opens the panel. -->
    <button
      class="plain strip"
      title="Show piles"
      aria-expanded="false"
      onclick={() => store.setPilesPanelOpen(true)}
    >
      <span aria-hidden="true">»</span>
      <span class="vertical">Piles</span>
    </button>
  {/if}
</aside>
<SourceDialog bind:this={sourceDialog} />
<DeleteSourceDialog bind:this={deleteDialog} />
<DeletePileDialog bind:this={deletePileDialog} ondeleted={focusAfterDelete} />
<DefaultPileDialog bind:this={defaultPileDialog} />
<ConfirmRefreshDialog bind:this={refreshDialog} />

<style>
  .piles {
    display: flex;
    grid-area: piles;
    flex-direction: column;
    box-sizing: border-box;
    position: relative;
    /* Its shadow falls on the Board, which comes after it. Its menus stack inside it, over the Board too. */
    z-index: var(--z-piles-panel);
    min-height: 0;
    padding: var(--space-2);
    border-inline-end: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  /* The shadow on the Board (§7.2). On a box of its own over the panel and its border, so that the clip
     keeps it from the top bar without cutting the panel's menus. Only its right side shows, and it takes
     no clicks. */
  .piles::after {
    content: "";
    position: absolute;
    inset: 0 -1px 0 0;
    box-shadow: var(--shadow-piles-panel);
    clip-path: inset(0 -100vmax 0 0);
    pointer-events: none;
  }

  /* No padding: the strip's button fills it, so a click anywhere on the strip opens the panel. */
  .collapsed {
    width: auto;
    padding: 0;
  }

  .resize {
    position: absolute;
    top: 0;
    right: calc(-1 * var(--resize-handle-width) / 2);
    bottom: 0;
    z-index: var(--z-handle);
    width: var(--resize-handle-width);
    cursor: col-resize;
    touch-action: none;
  }

  .resize:hover,
  .resize:focus-visible {
    background: var(--color-border);
  }

  .title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--font-size-title);
    font-weight: var(--font-weight-bold);
    text-align: start;
    background: var(--color-title-bar);
  }

  .title:hover {
    background: var(--color-title-bar-hover);
  }

  .strip {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
  }

  .vertical {
    writing-mode: vertical-rl;
    font-weight: var(--font-weight-bold);
  }

  .none {
    margin: 0;
    padding: var(--space-2);
    color: var(--color-text-muted);
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    color: var(--color-text-muted);
  }

  .search {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin-block: var(--space-1);
  }

  .find {
    flex: 1;
    min-width: 8em;
  }

  .filters {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
  }

  /* No box of its own: the Piles are laid out by the panel. */
  .all {
    display: contents;
  }

  .all.hidden {
    display: none;
  }

  /* On a phone the Piles scroll as one, between the panel's controls (§7.2). As tall as there is room, so
     that a Pile's menu isn't cut under a short list of Piles. */
  :global([data-phone]) .all:not(.hidden) {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
  }

  .create-piles {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-1);
    margin-top: auto;
  }

  .create-piles button {
    text-align: start;
  }

  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
