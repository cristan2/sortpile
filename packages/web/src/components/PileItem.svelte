<script lang="ts">
  import { itemPreview, itemTitle, type Item } from "@sortpile/core";
  import { getDrag } from "../drag/context.ts";
  import {
    noPreviewReason,
    previewFacts,
    PreviewImage,
  } from "../previews/face.svelte.ts";
  import { itemPriceFace } from "../previews/price.ts";
  import { getStore } from "../state/store.svelte.ts";
  import { cardCount } from "../state/piles.ts";
  import PriceView from "./PriceView.svelte";
  import LetterboxdChip from "./LetterboxdChip.svelte";
  import TypeChip from "./TypeChip.svelte";

  /**
   * A compact Item row of a Pile (§7.2): image, title, and the Price on the right with its discount. It drags onto the Board's Lists (§8.4). Its
   * ✕, shown on hover or focus, deletes it from My pile, asking first when it has Cards (§4.6).
   */
  let {
    item,
    placed,
    ondelete,
  }: {
    item: Item;
    /** Whether it has a Card on the current Board, which dims it. */
    placed: boolean;
    ondelete: () => void;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const title = $derived(itemTitle(item));
  const preview = $derived(itemPreview(item));
  /** An image that failed to load removes itself, leaving the empty slot rows without one have. */
  const image = new PreviewImage(() => preview.imageUrl);
  const imageUrl = $derived(image.url);
  /** The row has room for the title only; the rest of the preview shows on hover. */
  const tooltip = $derived(
    [title, previewFacts(item, preview)]
      .filter((part) => part !== "")
      .join(" · "),
  );

  /** The Price, when the active Board shows prices (§5.7.7). */
  const sources = $derived(store.state.sources);
  const showPrices = $derived(store.showPrices);
  const country = $derived(store.storeCountry);
  const price = $derived(itemPriceFace(item, sources, showPrices, country));

  /** Why the Item has no preview, when it has none (§5.4). A row has no editor to open, so it is a mark. */
  const noPreview = $derived(noPreviewReason(item, store.previewErrors));

  /** Set while the ✕ asks for confirmation: how many Cards the deletion removes too. */
  let confirming: number | null = $state(null);
  let deleteBox: HTMLElement | undefined = $state();

  function askDelete(): void {
    const cards = cardCount(store.state, item.id);
    if (cards > 0) {
      confirming = confirming === null ? cards : null;
      return;
    }
    ondelete();
  }

  function confirmDelete(): void {
    confirming = null;
    ondelete();
  }

  const focusFirst = (panel: HTMLElement) =>
    panel.querySelector<HTMLElement>("button")?.focus();

  /** Esc or a click outside dismisses the question, like a menu's. */
  function dismissOnEscape(event: KeyboardEvent): void {
    if (confirming !== null && event.key === "Escape") {
      confirming = null;
      deleteBox?.querySelector("button")?.focus();
    }
  }

  function dismissOnOutside(event: PointerEvent): void {
    if (confirming !== null && !deleteBox?.contains(event.target as Node))
      confirming = null;
  }
</script>

<svelte:window onkeydown={dismissOnEscape} onpointerdown={dismissOnOutside} />

<li
  class="item"
  class:placed
  use:drag.draggable={{ source: { kind: "item", itemId: item.id } }}
>
  <span class="image">
    {#if imageUrl !== undefined}
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onerror={image.onerror}
      />
    {/if}
  </span>
  <span class="title" title={tooltip}>{title}</span>
  {#if noPreview !== undefined}
    <span
      class="nopreview"
      role="img"
      aria-label="No preview: {noPreview}"
      title={noPreview}
    >
      ⚠
    </span>
  {/if}
  <LetterboxdChip {item} />
  <TypeChip {item} />
  {#if price !== undefined}
    <PriceView {price} row />
  {/if}
  {#if placed}
    <span class="visually-hidden">(placed)</span>
  {/if}
  <span class="delete-box" bind:this={deleteBox}>
    <button
      class="plain delete"
      aria-label="Delete item"
      title="Delete item"
      aria-expanded={confirming !== null}
      onclick={askDelete}
    >
      ✕
    </button>
    {#if confirming !== null}
      <div class="confirm" data-no-drag {@attach focusFirst}>
        <p>
          Also removes {confirming}
          {confirming === 1 ? "Card" : "Cards"}
        </p>
        <button class="danger" onclick={confirmDelete}>Delete</button>
        <button onclick={() => (confirming = null)}>Cancel</button>
      </div>
    {/if}
  </span>
</li>

<style>
  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-1);
    padding-inline: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    cursor: grab;
  }

  .image {
    flex: none;
    width: var(--pile-image-width);
    aspect-ratio: var(--card-image-ratio);
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .nopreview {
    flex: none;
    color: var(--color-text-muted);
  }

  .placed .title {
    color: var(--color-text-muted);
  }

  .placed img {
    opacity: var(--placed-image-opacity);
  }

  /* Over the Price, as the Card's ✕ is, so that it doesn't move it. */
  .delete {
    position: absolute;
    top: 50%;
    right: var(--space-1);
    transform: translateY(-50%);
    padding-block: 0;
    background: var(--color-surface);
    /* Hidden by opacity, not `visibility`, so that Tab still reaches it. */
    opacity: 0;
  }

  .item:hover .delete,
  .item:focus-within .delete {
    opacity: 1;
  }

  .confirm {
    position: absolute;
    top: 100%;
    right: 0;
    z-index: var(--z-menu);
    box-sizing: border-box;
    min-width: var(--menu-min-width);
    max-width: var(--menu-width);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  p {
    margin: 0 0 var(--space-2);
    padding-inline: var(--space-3);
  }
</style>
