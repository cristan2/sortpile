<script lang="ts">
  import {
    filterMatcher,
    MY_PILE_ID,
    type Board,
    type Filter,
    type Id,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import {
    defaultRole,
    searchPiles,
    searchRowLimit,
    type Pile,
  } from "../state/piles.ts";
  import { getDrag } from "../drag/context.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AddToList from "./AddToList.svelte";
  import PileHeader from "./PileHeader.svelte";
  import PileItem from "./PileItem.svelte";

  /**
   * What the search of every Pile and its filter found (§7.2), in place of the Piles: the Items that match
   * both, under each Pile's header row, which collapses them. The Piles' own filters have no part in it. A row
   * does what it does in its open Pile.
   */
  let {
    all,
    board,
    query,
    filter,
    placed,
    showPlaced,
    collapsed = $bindable(),
    inFull = $bindable(),
  }: {
    all: readonly Pile[];
    board: Board | undefined;
    query: string;
    filter: Filter;
    placed: ReadonlySet<Id>;
    showPlaced: boolean;
    /** The Piles collapsed to their header rows. The panel keeps it, as this component goes when the panel is hidden. */
    collapsed: ReadonlySet<Id>;
    /** The Piles whose "Show all" was clicked. The panel keeps it too. */
    inFull: ReadonlySet<Id>;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const nonePlaced: ReadonlySet<Id> = new Set();
  const result = $derived(
    searchPiles(
      all,
      query,
      showPlaced ? nonePlaced : placed,
      store.state.settings.pileSorts,
      undefined,
      filterMatcher(filter, store.state.sources),
    ),
  );

  /** Every match, in the order of the results, those behind "Show all" and in collapsed Piles too. */
  const matches = $derived(result.groups.flatMap((group) => group.rows));

  const rowLimit = (pileId: Id) =>
    searchRowLimit(result.found, inFull.has(pileId));

  let results: HTMLElement | undefined = $state();
  const sectionOf = (pileId: Id) =>
    results?.querySelector<HTMLElement>(
      `[data-found-pile="${CSS.escape(pileId)}"]`,
    );

  async function toggle(pileId: Id): Promise<void> {
    const collapsing = !collapsed.has(pileId);
    collapsed = new Set(
      collapsing
        ? [...collapsed, pileId]
        : [...collapsed].filter((id) => id !== pileId),
    );
    if (!collapsing) return;
    // Its header row was held at the top while its rows scrolled by: without them it would be above the view.
    await tick();
    sectionOf(pileId)?.scrollIntoView({ block: "nearest" });
  }

  /** The button goes, so the first row it adds takes the focus. */
  async function showAll(pileId: Id): Promise<void> {
    const firstAdded = rowLimit(pileId);
    inFull = new Set([...inFull, pileId]);
    await tick();
    sectionOf(pileId)
      ?.querySelectorAll(".items > .item")
      [firstAdded]?.querySelector<HTMLElement>("button")
      ?.focus();
  }

  // Another search or filter starts at its top, where its count and first Pile's name are.
  $effect(() => {
    void query;
    void filter;
    results?.scrollTo({ top: 0 });
  });

  /** Deletes an Item and its Cards. The next row takes the focus, or the previous one; with none, the
   * results, not the search box, where Ctrl+Z would be the field's own. */
  async function remove(pileId: Id, itemId: Id): Promise<void> {
    // With the rows a Pile's limit hides, as the first of them moves up into the deleted row's Pile.
    const rows = result.groups
      .filter(({ pile }) => !collapsed.has(pile.id))
      .flatMap(({ pile, rows }) =>
        rows.map((item, i) => ({
          pileId: pile.id,
          itemId: item.id,
          shown: i < rowLimit(pile.id),
        })),
      );
    const index = rows.findIndex(
      (row) => row.pileId === pileId && row.itemId === itemId,
    );
    // The Item may be in several Piles, and leaves them all.
    const other = (row: { itemId: Id }) => row.itemId !== itemId;
    const next =
      rows.slice(index).find(other) ??
      rows.findLast((row) => row.shown && other(row));
    // Refused, for its Card on a locked Board (§3.6): the row stays.
    if (store.do({ kind: "deleteItem", itemId }) === undefined) return;
    await tick();
    const button =
      next &&
      sectionOf(next.pileId)?.querySelector<HTMLElement>(
        `[data-drag-id="${CSS.escape(next.itemId)}"] button`,
      );
    (button ?? results)?.focus();
  }

  /** "Show all" and a delete move the focus to a row's ✕, where an Enter still held down would delete. */
  function ignoreHeldEnter(event: KeyboardEvent): void {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="results"
  data-rows
  role="region"
  aria-label="Search results"
  tabindex="-1"
  bind:this={results}
  use:drag.autoscroll={{ axis: "vertical" }}
  onkeydown={ignoreHeldEnter}
>
  <div class="summary">
    <p class="note" role="status">
      {result.found} found{result.hiddenPlaced > 0
        ? ` · ${result.hiddenPlaced} placed, hidden`
        : ""}
    </p>
    <AddToList
      {board}
      items={matches}
      {placed}
      onadded={() => results?.focus()}
    />
  </div>
  {#each result.groups as { pile, found, rows } (pile.id)}
    {@const open = !collapsed.has(pile.id)}
    {@const limit = rowLimit(pile.id)}
    <section aria-label="Found in {pile.name}" data-found-pile={pile.id}>
      <PileHeader
        id={pile.id}
        name={pile.name}
        logo={pile.id === MY_PILE_ID}
        mark={pile.source === undefined
          ? defaultRole(store.state, board, pile.id).mark
          : undefined}
        color={store.state.settings.pileColors[pile.id] ?? null}
        expanded={open}
        count={found}
        sticky="always"
        onclick={() => toggle(pile.id)}
      />
      {#if open}
        <ul class="items">
          {#each rows.slice(0, limit) as item (item.id)}
            <PileItem
              {item}
              pileId={pile.id}
              placed={placed.has(item.id)}
              ondelete={() => remove(pile.id, item.id)}
            />
          {/each}
        </ul>
        {#if found > limit}
          <button class="plain show-all" onclick={() => showAll(pile.id)}>
            Show all {found}
          </button>
        {/if}
      {/if}
    </section>
  {/each}
</div>

<style>
  .results {
    flex: 0 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  .summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-1);
    padding-inline-end: var(--space-1);
  }

  .note {
    margin: 0;
    padding-inline: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  /* The line that divides the Piles, as in the panel. */
  section {
    border-bottom: 1px solid var(--color-border);
  }

  .show-all {
    width: 100%;
    color: var(--color-text-muted);
    text-align: start;
    text-decoration: underline;
  }

  .items {
    margin: 0;
    padding: var(--space-1);
    list-style: none;
  }

  /* A row or control that takes the focus scrolls clear of the Pile's header row (`PileHeader`), which would cover
     it. More than that row's one line of text, so that the top of a control's own row shows too. */
  .items :global(:is(.item, button, select)),
  .show-all {
    scroll-margin-top: 3em;
  }
</style>
