<script lang="ts">
  import {
    placedItemIds,
    placingCard,
    type Board,
    type Id,
    type Item,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import {
    DROPDOWN_GAP_PX,
    dropdownPlace,
    dropdownSpan,
  } from "../dropdownPlace.ts";
  import { displayName } from "../names.ts";
  import {
    ADD_BOX_MAX_SUGGESTIONS,
    piles,
    searchPiles,
  } from "../state/piles.ts";
  import { getStore } from "../state/store.svelte.ts";
  import SuggestionRow from "./SuggestionRow.svelte";

  /**
   * The dropdown of a List's add box (§7.4): the Items that the search of all Piles (§7.2) finds for what
   * is typed, under each Pile's name. The box keeps the focus and hands its keys to `handleKey`. It is a
   * popover, in the browser's top layer, because the Board clips whatever sticks out of a List.
   */
  let {
    id,
    query,
    board,
    box,
    active = $bindable(),
    onpick,
    ondismiss,
  }: {
    /** The list's element id, for the box to name. */
    id: string;
    query: string;
    /** The Board of the List, which decides what is Placed. */
    board: Board | undefined;
    /** The add box, which the dropdown opens beside. */
    box: HTMLElement;
    /** The selected option's element id; none until an arrow key selects one. */
    active: string | undefined;
    /** An Item was picked; `edit` is Ctrl+Enter's (§7.4). */
    onpick: (itemId: Id, edit: boolean) => void;
    ondismiss: () => void;
  } = $props();

  const store = getStore();
  const nothingHidden: ReadonlySet<Id> = new Set();
  const result = $derived(
    searchPiles(
      piles(store.state),
      query,
      nothingHidden,
      store.state.settings.pileSorts,
      ADD_BOX_MAX_SUGGESTIONS,
    ),
  );
  const groups = $derived(result.groups.filter(({ rows }) => rows.length > 0));
  const placed = $derived(placedItemIds(store.state, board));

  /** An Item in two Piles has an option under each. */
  const optionId = (pileId: Id, item: Item) => `${id}-${pileId}-${item.id}`;
  const options = $derived(
    groups.flatMap(({ pile, rows }) =>
      rows.map((item) => ({ id: optionId(pile.id, item), itemId: item.id })),
    ),
  );

  function placedIn(item: Item): string | undefined {
    if (!placed.has(item.id)) return undefined;
    const card = placingCard(store.state, board, item.id);
    const list = card && store.state.lists[card.listId];
    return list && displayName(list.title);
  }

  /** Selects the option `step` away, through "none" at either end, which is the typed text itself. */
  async function move(step: 1 | -1): Promise<void> {
    const count = options.length + 1;
    const position = options.findIndex((option) => option.id === active) + 1;
    active = options[((position + step + count) % count) - 1]?.id;
    await tick();
    if (active !== undefined)
      document.getElementById(active)?.scrollIntoView({ block: "nearest" });
  }

  /** Acts on a key pressed in the box. False when it isn't the dropdown's, but the box's own. */
  export function handleKey(event: KeyboardEvent): boolean {
    if (options.length === 0 || event.isComposing) return false;
    const plain = !event.shiftKey && !event.altKey;
    const command = event.ctrlKey || event.metaKey;
    if (event.key === "Escape") {
      // Only the dropdown closes: not a question or a found Card too.
      event.stopPropagation();
      ondismiss();
    } else if (event.key === "ArrowDown" && plain && !command) void move(1);
    else if (event.key === "ArrowUp" && plain && !command) void move(-1);
    else if (event.key === "Enter" && plain) {
      const option = options.find((option) => option.id === active);
      if (option === undefined) return false;
      onpick(option.itemId, command);
    } else return false;
    event.preventDefault();
    return true;
  }

  let style = $state("");
  let popover: HTMLElement | undefined = $state();

  /** Beside the box, in the part of the window that shows, which a phone's keyboard makes smaller. */
  function place(): void {
    const rect = box.getBoundingClientRect();
    const { clientHeight, clientWidth } = document.documentElement;
    const view = window.visualViewport;
    const top = view?.offsetTop ?? 0;
    const bottom = view === null ? clientHeight : top + view.height;
    const left = view?.offsetLeft ?? 0;
    const right = view === null ? clientWidth : left + view.width;
    const span = dropdownSpan(rect, { left, right });
    const { side, maxHeight } = dropdownPlace(rect, { top, bottom });
    const edge =
      side === "below"
        ? `top: ${rect.bottom + DROPDOWN_GAP_PX}px`
        : `bottom: ${clientHeight - rect.top + DROPDOWN_GAP_PX}px`;
    style = `${edge}; left: ${span.left}px; width: ${span.width}px; max-height: ${maxHeight}px`;
  }

  // What is typed can wrap onto another line, which moves the box's edges.
  $effect(() => {
    void query;
    place();
  });

  // Another search starts at its top, where its first Pile's name is.
  $effect(() => {
    void query;
    popover?.scrollTo({ top: 0 });
  });

  $effect(() => {
    const view = window.visualViewport;
    view?.addEventListener("resize", place);
    // A phone moves the part that shows when its keyboard opens, with no scroll of the window.
    view?.addEventListener("scroll", place);
    // The Board or the List's Column scrolls, not the window, so the event is caught on its way down.
    window.addEventListener("scroll", place, true);
    return () => {
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
      window.removeEventListener("scroll", place, true);
    };
  });

  const show = (popover: HTMLElement) => popover.showPopover();
</script>

<svelte:window onresize={place} />

{#if options.length > 0}
  <!-- A press on it, its scrollbar included, leaves the focus in the box, whose blur closes it. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="suggestions"
    popover="manual"
    data-no-drag
    {style}
    bind:this={popover}
    onmousedown={(event) => event.preventDefault()}
    {@attach show}
  >
    <div {id} role="listbox" aria-label="Items in your Piles">
      {#each groups as { pile, found, rows } (pile.id)}
        <div role="group" aria-label={pile.name}>
          <div class="pile" aria-hidden="true">
            <span class="name">{pile.name}</span>
            <span class="count">({found})</span>
          </div>
          {#each rows as item (item.id)}
            {@const option = optionId(pile.id, item)}
            <SuggestionRow
              id={option}
              {item}
              placedIn={placedIn(item)}
              active={option === active}
              onpick={() => onpick(item.id, false)}
            />
          {/each}
        </div>
      {/each}
    </div>
    {#if result.found > ADD_BOX_MAX_SUGGESTIONS}
      <p>
        Only the first {ADD_BOX_MAX_SUGGESTIONS} show. Type more to narrow the search.
      </p>
    {/if}
  </div>
{/if}

<style>
  /* Placed by `place`, in place of the browser's centring of a popover. */
  .suggestions {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    margin: 0;
    padding: var(--space-2);
    overflow-y: auto;
    /* At its end, a swipe doesn't go on to scroll the Board and take the box away. */
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .pile {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding-inline: var(--space-2);
  }

  .name {
    overflow: hidden;
    font-weight: var(--font-weight-bold);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count,
  p {
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .count {
    flex: none;
  }

  p {
    margin: 0;
    padding-inline: var(--space-2);
  }
</style>
