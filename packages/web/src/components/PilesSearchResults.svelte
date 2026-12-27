<script lang="ts">
  import { filterMatcher, type Filter, type Id } from "@sortpile/core";
  import { tick } from "svelte";
  import {
    PILES_SEARCH_MAX_ROWS,
    searchPiles,
    type Pile,
  } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";
  import PileItem from "./PileItem.svelte";

  /**
   * What the search of every Pile and its filter found (§7.2), in place of the Piles: the Items that match
   * both, under each Pile's name. The Piles' own filters have no part in it. A row does what it does in its
   * open Pile.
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
      PILES_SEARCH_MAX_ROWS,
      filterMatcher(filter, store.state.sources),
    ),
  );

  let results: HTMLElement | undefined = $state();
  // Another search or filter starts at its top, where its count and first Pile's name are.
  $effect(() => {
    void query;
    void filter;
    results?.scrollTo({ top: 0 });
  });

  /** Deletes an Item and its Cards. The row that takes its place takes the focus, or the last one; with
   * none, the results, not the search box, where Ctrl+Z would be the field's own. */
  async function remove(pileId: Id, itemId: Id): Promise<void> {
    const rows = result.groups.flatMap(({ pile, rows }) =>
      rows.map((item) => ({ pileId: pile.id, itemId: item.id })),
    );
    const index = rows.findIndex(
      (row) => row.pileId === pileId && row.itemId === itemId,
    );
    // The Item may be in several Piles, and leaves them all.
    const other = (row: { itemId: Id }) => row.itemId !== itemId;
    const position = rows.slice(0, index).filter(other).length;
    store.do({ kind: "deleteItem", itemId });
    await tick();
    const left = results?.querySelectorAll<HTMLElement>(".items > .item") ?? [];
    const next = left[Math.min(position, left.length - 1)];
    (next?.querySelector<HTMLElement>("button") ?? results)?.focus();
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
    {#if rows.length > 0}
      <section aria-label="Found in {pile.name}">
        <h2 title={pile.name}>
          <span class="name">{pile.name}</span>
          <span class="count">({found})</span>
        </h2>
        <ul class="items">
          {#each rows as item (item.id)}
            <PileItem
              {item}
              placed={placed.has(item.id)}
              ondelete={() => remove(pile.id, item.id)}
            />
          {/each}
        </ul>
      </section>
    {/if}
  {/each}
  {#if result.found > PILES_SEARCH_MAX_ROWS}
    <p class="note">
      Only the first {PILES_SEARCH_MAX_ROWS} show. Type more, or add filters, to narrow
      the search.
    </p>
  {/if}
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

  h2 {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    padding-inline: var(--space-2);
    font-size: inherit;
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
