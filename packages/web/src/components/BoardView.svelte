<script lang="ts">
  import { repeatedCards, type Board, type Id } from "@sortpile/core";
  import { onDestroy, untrack } from "svelte";
  import {
    COMPACT_CARD_PHONE_SCALE,
    LIST_MIN_CARDS_HEIGHT_PX,
    LIST_SHRINK_FLOOR_PX,
    shareColumnHeight,
    type ListMeasure,
    type ListRoom,
  } from "../columnLayout.ts";
  import {
    clampColumnWidth,
    COLUMN_WIDTH_DEFAULT,
    COLUMN_WIDTH_MAX,
    COLUMN_WIDTH_MIN,
    COLUMN_WIDTH_PHONE_DEFAULT,
    loadColumnWidths,
    pruneColumnWidths,
    saveColumnWidths,
    type ColumnWidths,
  } from "../columnWidths.ts";
  import { COLUMN_SIDE_EDGE_PX } from "../drag/constants.ts";
  import { getDrag } from "../drag/context.ts";
  import { dragEdge, keyedWidth } from "../panelResize.ts";
  import { phone } from "../phone.ts";
  import {
    COLUMN_STACKED_MAX_WIDTH,
    STACKED_FACE_CLASS,
  } from "../stackedFace.ts";
  import { getStore } from "../state/store.svelte.ts";
  import ListView from "./ListView.svelte";
  import TextField from "./TextField.svelte";

  /**
   * The open Board: its Columns side by side, each with its Lists top to bottom, scrolling horizontally,
   * and the "add list" control (§3.2, §7.1).
   */
  let { board }: { board: Board } = $props();

  const store = getStore();
  const drag = getDrag();
  const columns = $derived(
    board.columns.map((column) => ({
      id: column.id,
      lists: column.listIds.flatMap((id) => store.state.lists[id] ?? []),
    })),
  );

  /** The Items with several Cards here, found once for all the Lists (§5.6.4). */
  const repeated = $derived(repeatedCards(store.state, board));

  let adding = $state(false);

  /** Whether the Board holds no Card, filtered out or not: then it shows the tips (§7.1). */
  const noCards = $derived(
    columns.every((column) =>
      column.lists.every((list) => list.cardIds.length === 0),
    ),
  );

  /** The Columns' widths, kept on this device only (§7.1): no Backup, Export or undo has them. */
  let widths: ColumnWidths = $state(loadColumnWidths(store.device));

  // A Column that no Board has any more loses its width, so the map doesn't grow forever, and an undo
  // that brings it back gets the default.
  $effect(() => {
    const existing = new Set(
      Object.values(store.state.boards).flatMap((b) =>
        b.columns.map((c) => c.id),
      ),
    );
    const kept = pruneColumnWidths(widths, existing);
    if (kept !== widths) {
      widths = kept;
      saveColumnWidths(kept, store.device);
    }
  });

  const defaultWidth = $derived(
    phone.current ? COLUMN_WIDTH_PHONE_DEFAULT : COLUMN_WIDTH_DEFAULT,
  );
  const widthOf = (id: string): number => widths[id] ?? defaultWidth;
  /** Whether a Column's Cards show their parts under each other (§7.3). */
  const isStacked = (id: string): boolean =>
    phone.current || widthOf(id) <= COLUMN_STACKED_MAX_WIDTH;

  function setWidth(id: string, width: number | undefined): void {
    const rest = Object.fromEntries(
      Object.entries(widths).filter(([other]) => other !== id),
    );
    widths =
      width === undefined ? rest : { ...rest, [id]: clampColumnWidth(width) };
    saveColumnWidths(widths, store.device);
  }

  /** Drags a Column's right edge: the left one stays where it is. */
  function startResize(event: PointerEvent, id: string): void {
    const left = (
      event.currentTarget as HTMLElement
    ).parentElement!.getBoundingClientRect().left;
    dragEdge(event, (x) => setWidth(id, x - left));
  }

  function resizeByKey(event: KeyboardEvent, id: string): void {
    const limits = { min: COLUMN_WIDTH_MIN, max: COLUMN_WIDTH_MAX };
    const next = keyedWidth(event, widthOf(id), limits, "ArrowRight");
    if (next !== undefined) setWidth(id, next);
  }

  /** How many times its own height a compact Card is made; the room a List keeps for its Cards follows. */
  const cardScale = $derived(phone.current ? COMPACT_CARD_PHONE_SCALE : 1);

  // The Lists of a Column share its height (§7.12). Each Column is measured on load, when it is resized
  // (with the window, or by its edge), and when a List's header, Cards, add box or collapsed state change
  // its height: never during a drag, which measured the zones once (§8.8), so a change then waits for it
  // to end.

  /** Each open List's share of its Column, as last measured. */
  let rooms: ReadonlyMap<Id, ListRoom> = $state.raw(new Map());

  const heightOf = (element: Element | null): number =>
    element?.getBoundingClientRect().height ?? 0;

  /** Measures a Column's Lists and gives each its room by the rule; only the rooms that change are set. */
  function layOut(column: HTMLElement): void {
    const sections = column.querySelectorAll<HTMLElement>(
      ":scope > section.list",
    );
    const current = untrack(() => rooms);
    // A List alone in its Column needs no measuring: its CSS keeps it within the Column, as before Columns
    // (§7.12). Skipping it keeps the Board's render within its budget (§14.1).
    if (sections.length <= 1) {
      const id = sections[0]?.dataset["dragId"];
      if (id !== undefined && current.has(id))
        rooms = new Map([...current].filter(([other]) => other !== id));
      return;
    }
    const measures: ListMeasure[] = [];
    for (const section of sections) {
      const id = section.dataset["dragId"] ?? "";
      const body = section.querySelector(":scope > .body");
      measures.push({
        id,
        header: heightOf(section) - heightOf(body),
        foot: heightOf(body?.querySelector(":scope > .foot") ?? null),
        cards: heightOf(body?.querySelector(".cards") ?? null),
        collapsed: body === null,
      });
    }
    const gap = parseFloat(getComputedStyle(column).rowGap) || 0;
    const shown = untrack(() => store.shownList?.listId);
    const scale = untrack(() => cardScale);
    const next = shareColumnHeight(
      heightOf(column),
      gap,
      measures,
      shown,
      LIST_MIN_CARDS_HEIGHT_PX * scale,
      LIST_SHRINK_FLOOR_PX * scale,
    );
    const changed = [...next].filter(([id, room]) => {
      const was = current.get(id);
      return was?.cards !== room.cards || was.shrunk !== room.shrunk;
    });
    if (changed.length > 0) rooms = new Map([...current, ...changed]);
  }

  /** The Columns waiting for a drag to end before they are measured. Not reactive: nothing renders it. */
  let waiting: HTMLElement[] = [];

  function layOutWaiting(): void {
    const columns = waiting;
    waiting = [];
    for (const column of columns) if (column.isConnected) layOut(column);
  }

  function layOutLater(column: HTMLElement): void {
    if (!waiting.includes(column)) waiting.push(column);
    drag.afterDrag(layOutWaiting);
  }

  // Called after layout and before paint, so a change shows in the same frame.
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const column = target.closest<HTMLElement>(".column");
      if (column !== null) layOutLater(column);
    }
  });
  onDestroy(() => observer.disconnect());

  /**
   * Watches what a Column's layout depends on: the Column itself, and each List's header, Cards and foot.
   * Not the Lists themselves, nor anything else a room resizes: a room applied in the observer's callback
   * would then resize what it watches, and the browser reports a ResizeObserver loop.
   */
  const observe = (node: HTMLElement) => {
    observer.observe(node);
    return { destroy: () => observer.unobserve(node) };
  };

  let boardElement: HTMLElement | undefined = $state();

  // A List added to or taken from a Column, or collapsed or opened, resizes nothing the observer watches,
  // a List the app must show a Card in changes the order in which they shrink, and a phone's Lists keep
  // more room for their Cards: all lay the Columns out again.
  /**
   * Which Lists each Column holds, a collapsed one marked: a string, so that an operation that moves or
   * collapses none lays nothing out.
   */
  const arrangement = $derived(
    board.columns
      .map((column) =>
        column.listIds
          .map((id) => (store.isCollapsed(id) ? `-${id}` : id))
          .join(","),
      )
      .join("|"),
  );
  // Not on its first run: the observer measures every Column in the first frame, after its layout, where
  // measuring now would force the layout early, into the Board's render time (§14.1).
  let mounted = false;
  $effect(() => {
    void arrangement;
    void store.shownList;
    void cardScale;
    if (!mounted) {
      mounted = true;
      return;
    }
    untrack(() => {
      for (const column of boardElement?.querySelectorAll<HTMLElement>(
        ":scope > .column",
      ) ?? [])
        layOutLater(column);
    });
  });
</script>

<!--
  The tips (§7.1) are the Board's background, not part of it: a layer behind the scrolling Board, centred
  in the room it shows, which Lists paint over and which neither a new List nor a scroll moves. No heading
  or control, so no query for the Board's own parts finds them, and no pointer events, so every drag and
  click goes to the Board above.
-->
<div class="board-area">
  {#if noCards && !board.locked}
    <div class="tips">
      <div>
        <p><strong>Things you can try</strong></p>
        <ul>
          <li>
            Import your Steam wishlist with <strong>
              + Create pile from source
            </strong>
          </li>
          <li>Or paste a game's link into a List's box</li>
          <li>Make a few Lists: Strategy games, Games for winter…</li>
          <li>Drag your games into them. Lists can move too</li>
          <li>Experiment with new lists, new sources, new links</li>
        </ul>
      </div>
    </div>
  {/if}
  <!-- The drag layer goes in here, so that a ghost keeps the Board's face (data-drag-host). Simple view is
    the compact face with more taken away, so it has both classes. -->
  <div
    bind:this={boardElement}
    class="board"
    class:compact={board.compact || board.simple}
    class:simple={board.simple}
    class:locked={board.locked}
    style:--compact-card-scale={cardScale}
    data-drag-host
    use:drag.dropzone={{
      target: { kind: "board", boardId: board.id },
      accepts: ["list"],
      axis: "horizontal",
    }}
    use:drag.autoscroll={{ axis: "horizontal" }}
  >
    <!--
    A Column is the Board's drop entry for a dragged List (data-drag-id), so it carries its own id: near its
    sides a List drops between Columns, and anywhere else above or below one of its Lists (§8.5).
  -->
    {#each columns as column (column.id)}
      <div
        class={["column", isStacked(column.id) && STACKED_FACE_CLASS]}
        data-drag-id={column.id}
        style:width="{widthOf(column.id)}px"
        use:observe
        use:drag.dropzone={{
          target: { kind: "column", columnId: column.id },
          accepts: ["list"],
          axis: "vertical",
          sides: COLUMN_SIDE_EDGE_PX,
        }}
      >
        {#each column.lists as list (list.id)}
          <ListView {list} {repeated} room={rooms.get(list.id)} {observe} />
        {/each}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div
          class="resize"
          role="separator"
          tabindex="0"
          aria-label="Resize column {column.lists[0]?.title ?? ''}"
          aria-orientation="vertical"
          aria-valuemin={COLUMN_WIDTH_MIN}
          aria-valuemax={COLUMN_WIDTH_MAX}
          aria-valuenow={widthOf(column.id)}
          title="Drag to resize; double-click to reset"
          onpointerdown={(e) => startResize(e, column.id)}
          onkeydown={(e) => resizeByKey(e, column.id)}
          ondblclick={() => setWidth(column.id, undefined)}
        ></div>
      </div>
    {/each}
    <!-- As wide as a new Column (§7.1). -->
    <div class="add-list" style:width="{defaultWidth}px">
      {#if columns.length === 0 && !adding}
        <p class="empty">This board has no lists yet.</p>
      {/if}
      {#if board.locked}
        <!-- Nothing can be added (§3.6). -->
      {:else if adding}
        <TextField
          label="New list title"
          placeholder="List title"
          stayOpen
          onsubmit={(title) =>
            store.do({ kind: "addList", boardId: board.id, title })}
          oncancel={() => (adding = false)}
        />
      {:else}
        <button onclick={() => (adding = true)}>+ Add list</button>
      {/if}
    </div>
  </div>
</div>

<style>
  /* Above its background of tips, which shows through where nothing covers it. */
  .board {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: var(--list-gap);
    box-sizing: border-box;
    height: 100%;
    padding: var(--space-3);
    overflow-x: auto;
  }

  /* Nothing on a locked Board drags (§3.6), so nothing says it can (§8.10). */
  .board.locked {
    --draggable-cursor: default;
    --draggable-hover-shadow: none;
    --card-hover-tint-mix: 0%;
    /* Its Cards have no control on the right to leave room for. */
    --card-control-room: 0;
  }

  /*
   * As tall as the Board, which its Lists share (§7.12). It never scrolls: the rule fits its Lists in it.
   * Only when even their headers don't fit does the Board scroll down, so that none is out of reach.
   */
  .column {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--list-gap);
    align-self: stretch;
    min-height: 0;
    position: relative;
  }

  /* On the Column's right edge, in the gap between Columns, like the panels' separators. */
  .resize {
    position: absolute;
    top: 0;
    right: calc(-1 * var(--list-gap) / 2 - var(--resize-handle-width) / 2);
    bottom: 0;
    z-index: 1;
    width: var(--resize-handle-width);
    cursor: col-resize;
    touch-action: none;
  }

  /* Always there, so that the separator can be found without a hover. In the colour of the solid bar
     below, so that it disappears into it. */
  .resize::before {
    content: "";
    position: absolute;
    inset-block: 0;
    left: 50%;
    border-left: 1px dashed var(--color-border);
  }

  .resize:hover,
  .resize:focus-visible {
    background: var(--color-border);
  }

  .add-list {
    flex: none;
  }

  /* Holds the Board over its background of tips. */
  .board-area {
    position: relative;
    height: 100%;
  }

  /* The Board's background: centred in the room the Board shows, under everything on it. */
  .tips {
    display: flex;
    position: absolute;
    inset: 0;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    color: var(--color-text-hint);
    font-size: var(--font-size-hint);
    pointer-events: none;
    user-select: none;
  }

  .tips p {
    margin: 0 0 var(--space-3);
  }

  .tips ul {
    margin: 0;
    padding-left: 1.2em;
  }

  .empty {
    margin: 0 0 var(--space-3);
    color: var(--color-text-muted);
  }
</style>
