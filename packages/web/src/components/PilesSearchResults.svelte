<script lang="ts">
  import { filterMatcher, type Filter, type Id } from "@sortpile/core";
  import { tick } from "svelte";
  import { searchPiles, searchRowLimit, type Pile } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";
  import PileItem from "./PileItem.svelte";

  /**
   * What the search of every Pile and its filter found (§7.2), in place of the Piles: the Items that match
   * both, under each Pile's name, which collapses them. The Piles' own filters have no part in it. A row
   * does what it does in its open Pile.
   */
  let {
    all,
    query,
    filter,
    placed,
    showPlaced,
  }: {
    all: readonly Pile[];
    query: string;
    filter: Filter;
    placed: ReadonlySet<Id>;
    showPlaced: boolean;
  } = $props();

  const store = getStore();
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

  /** Kept while the text or the filter changes: this component goes once both are clear. */
  let collapsed: ReadonlySet<Id> = $state.raw(new Set());
  /** The Piles whose "Show all" was clicked, until the text or the filter changes. */
  let inFull: ReadonlySet<Id> = $derived.by(() => {
    void query;
    void filter;
    return new Set<Id>();
  });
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
    // Its name was held at the top while its rows scrolled by: without them it would be above the view.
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
        rows.map((item) => ({ pileId: pile.id, itemId: item.id })),
      );
    const index = rows.findIndex(
      (row) => row.pileId === pileId && row.itemId === itemId,
    );
    // The Item may be in several Piles, and leaves them all.
    const other = (row: { itemId: Id }) => row.itemId !== itemId;
    const next = rows.slice(index).find(other) ?? rows.findLast(other);
    store.do({ kind: "deleteItem", itemId });
    await tick();
    const button =
      next &&
      sectionOf(next.pileId)?.querySelector<HTMLElement>(
        `[data-drag-id="${CSS.escape(next.itemId)}"] button`,
      );
    (button ?? results)?.focus();
  }
</script>

<div
  class="results"
  role="region"
  aria-label="Search results"
  tabindex="-1"
  bind:this={results}
>
  <p class="note" role="status">
    {result.found} found{result.hiddenPlaced > 0
      ? ` · ${result.hiddenPlaced} placed, hidden`
      : ""}
  </p>
  {#each result.groups as { pile, found, rows } (pile.id)}
    {@const open = !collapsed.has(pile.id)}
    {@const limit = rowLimit(pile.id)}
    <section aria-label="Found in {pile.name}" data-found-pile={pile.id}>
      <h2>
        <button
          class="plain header"
          aria-expanded={open}
          title={pile.name}
          onclick={() => toggle(pile.id)}
        >
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span class="name">{pile.name}</span>
          <span class="count">({found})</span>
        </button>
      </h2>
      {#if open}
        <ul class="items">
          {#each rows.slice(0, limit) as item (item.id)}
            <PileItem
              {item}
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

  .note {
    margin: 0;
    padding-inline: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  /* At the top while its rows scroll by, so that a click collapses them from anywhere in them. */
  h2 {
    position: sticky;
    top: 0;
    z-index: 1;
    margin: 0;
    background: var(--color-surface);
    font-size: inherit;
  }

  .header {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    width: 100%;
    text-align: start;
  }

  .show-all {
    width: 100%;
    color: var(--color-text-muted);
    text-align: start;
    text-decoration: underline;
  }

  .name {
    overflow: hidden;
    font-weight: var(--font-weight-bold);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    flex: none;
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
    font-weight: normal;
  }

  .items {
    margin: 0;
    padding: var(--space-1);
    list-style: none;
  }
</style>
