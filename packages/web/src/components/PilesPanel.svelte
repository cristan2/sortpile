<script lang="ts">
  import type { Board, Id } from "@sortpile/core";
  import {
    MY_PILE_ID,
    NO_OPEN_PILE_ID,
    PILES_WIDTH_DEFAULT,
    PILES_WIDTH_MAX,
    PILES_WIDTH_MIN,
    placedItemIds,
  } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";
  import { piles } from "../state/piles.ts";
  import { sourceAdapters } from "../sources/adapters.ts";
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

  /** The open panel's width (§7.1); a collapsed panel ignores it. */
  const width = $derived(settings.pilesPanelWidth ?? PILES_WIDTH_DEFAULT);
  /** What an arrow key moves the edge by, and Shift multiplies it by (default). */
  const KEY_STEP = 16;
  const KEY_STEP_LARGE = 64;
  let aside: HTMLElement | undefined = $state();

  /** Drags the panel's right edge: the width follows the pointer, which a pointer capture keeps. */
  function startResize(event: PointerEvent): void {
    if (event.button !== 0 || aside === undefined) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const left = aside.getBoundingClientRect().left;
    const move = (e: PointerEvent) =>
      store.setPilesPanelWidth(e.clientX - left);
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  function resizeByKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const to: Record<string, number | undefined> = {
      ArrowLeft: width - step,
      ArrowRight: width + step,
      Home: PILES_WIDTH_MIN,
      End: PILES_WIDTH_MAX,
    };
    const next = to[event.key];
    if (next === undefined) return;
    event.preventDefault();
    store.setPilesPanelWidth(next);
  }

  const hasSources = $derived(all.length > 1);
  let sourceDialog: SourceDialog;
  let deleteDialog: DeleteSourceDialog;
</script>

<aside
  class="piles"
  class:collapsed={!settings.pilesPanelOpen}
  aria-label="Piles"
  style:width={settings.pilesPanelOpen ? `${width}px` : undefined}
  bind:this={aside}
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
        ondeletesource={(source) => deleteDialog.show(source)}
        onexport={(exp) => sourceDialog.addFromExport(exp)}
      />
    {/each}
    {#if sourceAdapters.length > 0}
      <button class="plain add-source" onclick={() => sourceDialog.add()}>
        + Add source
      </button>
    {/if}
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

<style>
  .piles {
    display: flex;
    grid-area: piles;
    flex-direction: column;
    box-sizing: border-box;
    position: relative;
    min-height: 0;
    padding: var(--space-2);
    border-inline-end: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .collapsed {
    width: auto;
  }

  .resize {
    position: absolute;
    top: 0;
    right: calc(-1 * var(--resize-handle-width) / 2);
    bottom: 0;
    z-index: var(--z-menu);
    width: var(--resize-handle-width);
    cursor: col-resize;
    touch-action: none;
  }

  .resize:hover,
  .resize:focus-visible {
    background: var(--color-border);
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
