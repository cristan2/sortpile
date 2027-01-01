<script lang="ts">
  import { itemPreview, itemTitle, type Id, type Item } from "@sortpile/core";
  import { getDrag } from "../drag/context.ts";
  import { completionTimeNote } from "../previews/completionTime.ts";
  import {
    hasUnknownPageType,
    bareUnreadableSite,
    noPreviewReason,
    previewFacts,
    PreviewImage,
  } from "../previews/face.svelte.ts";
  import { itemPriceFace } from "../previews/price.ts";
  import { getStore } from "../state/store.svelte.ts";
  import { tick } from "svelte";
  import { cardCount } from "../state/piles.ts";
  import PriceView from "./PriceView.svelte";
  import FetchingPreview from "./FetchingPreview.svelte";
  import UnreadableChip from "./UnreadableChip.svelte";
  import TypeChip from "./TypeChip.svelte";

  /**
   * A compact Item row of a Pile (§7.2): image, title, and the Price on the right with its discount. It drags onto the Board's
   * Lists (§8.4), and from an Own pile onto another (§8.3). Its
   * ✕, shown on hover or focus, deletes it everywhere, asking first when it has Cards (§4.6). A Placed
   * row doesn't drag: a click on it, or Enter on its title, finds the Card that places it on the Board.
   * It takes the focus, for the keys that `CardMoves` handles for every row and Card (§7.5).
   * On a phone, or in a narrow panel, the image, the title and the Price are under each other.
   */
  let {
    item,
    pileId,
    placed,
    ondelete,
  }: {
    item: Item;
    /** The Pile the row is in: an Item can show in several. */
    pileId: Id;
    /** Whether it is Placed on the current Board (§3.4), which dims it and stops its drag. */
    placed: boolean;
    ondelete: () => void;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const title = $derived(itemTitle(item));
  const preview = $derived(itemPreview(item));
  const bareSite = $derived(bareUnreadableSite(item));
  /** A bare Item of an unreadable site whose lookup still has an answer to wait for says so, instead of warning (§7.3). */
  const fetchingBare = $derived(
    bareSite !== undefined && store.isCatalogWaiting(item),
  );
  const unknownPageType = $derived(hasUnknownPageType(item));
  /** An image that failed to load removes itself, leaving what a row without one has: an empty slot, or
   * nothing when stacked. */
  const image = new PreviewImage(() => preview.imageUrl);
  const imageUrl = $derived(image.url);
  /** Where its completion time comes from, when it has one (§5.8). */
  const completionTime = $derived(completionTimeNote(item));
  /**
   * Why the Item has no preview, when it has none (§5.4). A row has no editor to open, so it is a mark. It
   * takes the image's empty slot: an Item with an image never has one.
   */
  const noPreview = $derived(noPreviewReason(item, store));
  /** The row has room for the title only; the rest of the preview, or why it has none, shows on hover. */
  const tooltip = $derived(
    [
      [title, previewFacts(item, preview)]
        .filter((part) => part !== "")
        .join(" · "),
      completionTime,
      noPreview === undefined ? undefined : `No preview: ${noPreview}`,
    ]
      .filter((line) => line !== undefined)
      .join("\n"),
  );

  /** The Price, when the active Board shows prices (§5.7.7). */
  const sources = $derived(store.state.sources);
  const showPrices = $derived(store.showPrices);
  const country = $derived(store.storeCountry);
  const price = $derived(itemPriceFace(item, sources, showPrices, country));

  /** Whether a chip is at the row's right edge, with no Price after it, where the ✕ would cover it. */
  const chipAtEdge = $derived(
    price === undefined &&
      (unknownPageType || (bareSite !== undefined && !fetchingBare)),
  );

  /**
   * Scrolls the Board to the Card that places the Item, its own or a Duplicate's, and focuses it; the
   * store highlights it (§7.2). No smooth scrolling (§1): it jumps.
   */
  async function findCard(): Promise<void> {
    const cardId = store.findCard(item.id);
    if (cardId === undefined) return;
    await tick();
    const card = document.querySelector<HTMLElement>(
      `[data-card-id="${CSS.escape(cardId)}"]`,
    );
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
    card?.focus({ preventScroll: true });
  }

  /** A click anywhere on a Placed row but its buttons, which act for themselves. */
  function onclick(event: MouseEvent): void {
    if (placed && (event.target as Element).closest("button") === null)
      void findCard();
  }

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
    // The question goes, and its button with it. The row takes the focus on when it goes too, but stays
    // when the deletion is refused (§3.6).
    deleteBox?.querySelector("button")?.focus();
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

<!-- The title's button is the keyboard's way to find the Card; the row's click is a larger target. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<li
  class="item"
  tabindex="0"
  aria-label={title}
  data-item-id={item.id}
  data-pile-id={pileId}
  class:placed
  class:chip-at-edge={chipAtEdge}
  title={tooltip}
  use:drag.draggable={{
    source: { kind: "item", itemId: item.id, pileId },
    disabled: placed,
  }}
  {onclick}
>
  <span
    class="image"
    class:none={imageUrl === undefined && noPreview === undefined}
    class:marked={noPreview !== undefined}
  >
    {#if imageUrl !== undefined}
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onerror={image.onerror}
      />
    {:else if noPreview !== undefined}
      <span
        class="nopreview"
        role="img"
        aria-label="No preview: {noPreview}"
        title={noPreview}
      >
        ⚠
      </span>
    {/if}
  </span>
  {#if placed}
    <button
      class="plain title"
      aria-label="{title} (placed): find its card"
      onclick={findCard}
    >
      {title}
    </button>
  {:else}
    <span class="title">{title}</span>
  {/if}
  {#if fetchingBare}<FetchingPreview />{:else if bareSite}<UnreadableChip
      site={bareSite}
    />{/if}
  {#if unknownPageType}<TypeChip {item} />{/if}
  {#if price !== undefined}
    <PriceView {price} row />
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
      <!-- The empty title keeps the row's tooltip off the question. -->
      <div
        class="confirm"
        title=""
        data-no-drag
        data-own-keys
        {@attach focusFirst}
      >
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

  /* With a locked Board open, no row drags (§3.6), so none says it can (§8.10). A Placed row still finds
     its Card, and keeps its pointing hand. */
  :global(.board-locked) .item:not(.placed) {
    --draggable-hover-shadow: none;
    cursor: default;
  }

  /* The cue that the row can be dragged, as on a Card. A Placed row can't be, so it has none. */
  .item:not(.placed):hover {
    box-shadow: var(--draggable-hover-shadow);
  }

  /* The row that the next key acts on (§7.2): the highlight of a focused Card. */
  .item:is(:focus-within, :global([data-choosing])) {
    outline: var(--found-outline-width) solid var(--color-accent);
    /* Inside the row, so that the scrolling box around it doesn't cut it. */
    outline-offset: calc(-1 * var(--found-outline-width));
    background: var(--color-found-bg);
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

  .marked {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .nopreview {
    color: var(--color-text-muted);
  }

  /* Room for the ✕, so that it doesn't cover the chip. */
  .chip-at-edge {
    padding-inline-end: var(--pile-delete-room);
  }

  .placed {
    cursor: pointer;
  }

  .placed .title {
    padding: 0;
    color: var(--color-text-muted);
    font: inherit;
    text-align: start;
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

  .item:focus-within .delete {
    background: var(--color-found-bg);
  }

  /* As on a Card: a border, and the row's hover tint, which a Placed row hasn't, so that it isn't a
     patch without it. */
  .item:hover .delete {
    border-color: var(--hover-control-border);
  }

  .item:not(.placed):hover .delete {
    box-shadow: var(--draggable-hover-shadow);
  }

  /*
   * Stacked (§7.2), on a phone or in a narrow panel: three rows, each the row's full width. The marks of a
   * missing or unread preview go before the Price: the "no preview" mark leaves the image's place for
   * theirs. An Item with no image has no image row, rather than a large empty box.
   */
  :global(.stacked-face) .item {
    flex-wrap: wrap;
    row-gap: var(--space-2);
    box-sizing: border-box;
    margin-top: var(--space-2);
    padding: var(--space-2);
  }

  /* Tall enough for a finger, even with no image. */
  :global([data-phone]) .item {
    min-height: var(--phone-row-min-height);
  }

  :global(.stacked-face) .image {
    width: 100%;
    aspect-ratio: var(--stacked-image-ratio);
  }

  :global(.stacked-face) .image.none {
    display: none;
  }

  /* After the title, and before the chips and the Price, which follow it in the markup. */
  :global(.stacked-face) .image.marked {
    width: auto;
    aspect-ratio: auto;
  }

  :global(.stacked-face) .image.marked ~ .title {
    order: -1;
  }

  /* A finger resting on an <img> gets the browser's image menu; on the row, it starts a drag. */
  :global([data-phone]) img {
    pointer-events: none;
  }

  :global(.stacked-face) .title {
    display: -webkit-box;
    flex: 0 0 100%;
    overflow-wrap: anywhere;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--card-title-lines);
    line-clamp: var(--card-title-lines);
  }

  /* In the corner, over the image. */
  :global(.stacked-face) .delete {
    top: var(--space-1);
    transform: none;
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
