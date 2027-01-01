<script lang="ts">
  import type { Board, Id } from "@sortpile/core";
  import { dropdownStyle, onBoxMoved } from "../dropdownPlace.ts";
  import { displayName } from "../names.ts";
  import { shownPiles, type Pile } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * The "Choose piles…" button of the Piles panel and its checklist (§7.2): every Pile, ticked when the
   * open Board shows it. A tick takes effect at once, as one operation. With nothing to choose, it is nothing.
   *
   * The checklist is a popover, as the filters' dropdown is (`FilterButton`), and the browser closes it the
   * same way.
   */
  let { all, board }: { all: readonly Pile[]; board: Board } = $props();

  /** The checklist's width in px (default). */
  const WIDTH_PX = 280;

  const store = getStore();
  const id = $props.id();
  let button: HTMLButtonElement | undefined = $state();
  let dropdown: HTMLElement | undefined = $state();
  let open = $state(false);
  let style = $state("");

  const shownIds = $derived(
    new Set(shownPiles(all, board).map((pile) => pile.id)),
  );
  const hiddenIds = $derived(
    all.map((pile) => pile.id).filter((pileId) => !shownIds.has(pileId)),
  );
  /** My pile alone is no choice, unless it is hidden. Not while open: a tick mustn't take the list away. */
  const useful = $derived(all.length > 1 || hiddenIds.length > 0 || open);

  /** Hides a Pile on the open Board, and focuses the button, since what was pressed may go with the Pile. */
  export function hide(pileId: Id): void {
    setShown(pileId, false);
    button?.focus();
  }

  /** Focuses the button, for when the Pile that had the focus is gone. */
  export function focus(): void {
    button?.focus();
  }

  function setShown(pileId: Id, show: boolean): void {
    const others = hiddenIds.filter((other) => other !== pileId);
    setHidden(show ? others : [...others, pileId]);
  }

  function setHidden(pileIds: readonly Id[]): void {
    store.do({ kind: "setBoardHiddenPiles", boardId: board.id, pileIds });
  }

  function place(): void {
    if (button !== undefined) style = dropdownStyle(button, WIDTH_PX);
  }

  $effect(() => (open ? onBoxMoved(place) : undefined));

  function focusFirst(): void {
    dropdown?.querySelector<HTMLElement>("input")?.focus();
  }
</script>

{#if useful}
  <button bind:this={button} class="plain" popovertarget="{id}-dropdown">
    Choose piles…
    {#if hiddenIds.length > 0}({hiddenIds.length} hidden){/if}
  </button>
  <div
    id="{id}-dropdown"
    class="dropdown"
    popover="auto"
    role="group"
    aria-labelledby="{id}-title"
    data-no-drag
    {style}
    bind:this={dropdown}
    onbeforetoggle={(event) => {
      open = event.newState === "open";
      if (open) place();
    }}
    ontoggle={(event) => {
      if (event.newState === "open") focusFirst();
    }}
  >
    <p id="{id}-title">Piles shown on {displayName(board.name)}</p>
    <div class="every-pile">
      <button class="plain" onclick={() => setHidden([])}>Select all</button>
      <button
        class="plain"
        onclick={() => setHidden(all.map((pile) => pile.id))}
      >
        Unselect all
      </button>
    </div>
    {#each all as pile (pile.id)}
      <label>
        <input
          type="checkbox"
          checked={shownIds.has(pile.id)}
          onchange={(event) => setShown(pile.id, event.currentTarget.checked)}
        />
        {pile.name}
      </label>
    {/each}
  </div>
{/if}

<style>
  /* Placed by `place`, in place of the browser's centring of a popover. */
  .dropdown {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    margin: 0;
    padding: var(--space-3);
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
  }

  p {
    margin: 0 0 var(--space-2);
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-block: var(--space-1);
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  label:hover {
    background: var(--color-surface-hover);
  }

  input {
    flex: none;
  }

  .every-pile {
    display: flex;
    gap: var(--space-3);
    margin-bottom: var(--space-1);
  }

  .every-pile button {
    padding-inline: 0;
    text-decoration: underline;
  }

  /* Easier to tap, as in the filters' dropdown. */
  :global([data-phone]) label,
  :global([data-phone]) .every-pile button {
    min-height: var(--phone-filter-height);
  }
</style>
