<script lang="ts">
  import type { Board, Id } from "@sortpile/core";
  import { MY_PILE_ID, NO_OPEN_PILE_ID } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";
  import { piles, placedItemIds } from "../state/piles.ts";
  import { sourceAdapters } from "../sources/adapters.ts";
  import ApplyOptionsDialog from "./ApplyOptionsDialog.svelte";
  import DeleteSourceDialog from "./DeleteSourceDialog.svelte";
  import PileView from "./PileView.svelte";
  import SourceDialog from "./SourceDialog.svelte";

  /**
   * The Piles panel of §7.2, left of the Board: a header row per Pile, and the Items of the one open
   * Pile. It collapses to a narrow strip. `board` is the current Board, which decides what is placed.
   */
  let { board }: { board: Board | undefined } = $props();

  const store = getStore();
  const settings = $derived(store.state.settings);
  const all = $derived(piles(store.state));
  const placed = $derived(placedItemIds(store.state, board));
  /** The open Pile: the stored one, or My pile when none is stored or it is gone; none once it was closed. */
  const openId: Id | null = $derived(
    settings.openPileId === NO_OPEN_PILE_ID
      ? null
      : all.some((pile) => pile.id === settings.openPileId)
        ? (settings.openPileId as Id)
        : MY_PILE_ID,
  );

  /** Not stored: off again on every start (§7.2). */
  let showPlaced = $state(false);

  const hasSources = $derived(all.length > 1);
  let sourceDialog: SourceDialog;
  let deleteDialog: DeleteSourceDialog;
  let applyDialog: ApplyOptionsDialog;
</script>

<aside
  class="piles"
  class:collapsed={!settings.pilesPanelOpen}
  aria-label="Piles"
>
  {#if settings.pilesPanelOpen}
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
      <button
        class="plain"
        aria-label="Hide piles"
        title="Hide piles"
        aria-expanded="true"
        onclick={() => store.setPilesPanelOpen(false)}
      >
        «
      </button>
    </div>
    {#each all as pile (pile.id)}
      <PileView
        {pile}
        {placed}
        {showPlaced}
        open={pile.id === openId}
        loading={store.loading.get(pile.id)}
        onopen={() => store.openPile(pile.id)}
        onclose={() => store.closePile()}
        onsettings={(source) => sourceDialog.edit(source)}
        onapplyoptions={(source) => applyDialog.show(source)}
        ondeletesource={(source) => deleteDialog.show(source)}
        onexport={(exp) => sourceDialog.addFromExport(exp)}
      />
    {/each}
    {#if sourceAdapters.length > 0}
      <button class="plain add-source" onclick={() => sourceDialog.add()}>
        + Add source
      </button>
    {/if}
  {:else}
    <button
      class="plain"
      aria-label="Show piles"
      title="Show piles"
      aria-expanded="false"
      onclick={() => store.setPilesPanelOpen(true)}
    >
      »
    </button>
  {/if}
</aside>
<SourceDialog bind:this={sourceDialog} />
<DeleteSourceDialog bind:this={deleteDialog} />
<ApplyOptionsDialog bind:this={applyDialog} />

<style>
  .piles {
    display: flex;
    grid-area: piles;
    flex-direction: column;
    box-sizing: border-box;
    width: var(--piles-width);
    min-height: 0;
    padding: var(--space-2);
    border-inline-end: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .collapsed {
    width: auto;
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--color-text-muted);
  }

  .add-source {
    margin-top: auto;
    text-align: start;
  }

  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
