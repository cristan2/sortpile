<script lang="ts">
  import type { Board } from "@sortpile/core";
  import {
    clampColumnWidth,
    COLUMN_WIDTH_DEFAULT,
    COLUMN_WIDTH_MAX,
    COLUMN_WIDTH_MIN,
    loadColumnWidths,
    pruneColumnWidths,
    saveColumnWidths,
    type ColumnWidths,
  } from "../columnWidths.ts";
  import { getDrag } from "../drag/context.ts";
  import { dragEdge, keyedWidth } from "../panelResize.ts";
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

  let adding = $state(false);

  /** The Columns' widths, kept on this device only (§7.1): no Backup, Export or undo has them. */
  let widths: ColumnWidths = $state(loadColumnWidths());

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
      saveColumnWidths(kept);
    }
  });

  const widthOf = (id: string): number => widths[id] ?? COLUMN_WIDTH_DEFAULT;

  function setWidth(id: string, width: number | undefined): void {
    const rest = pruneColumnWidths(
      widths,
      new Set(Object.keys(widths).filter((other) => other !== id)),
    );
    widths =
      width === undefined ? rest : { ...rest, [id]: clampColumnWidth(width) };
    saveColumnWidths(widths);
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
</script>

<!-- The drag layer goes in here, so that a ghost keeps the compact face (data-drag-host). -->
<div
  class="board"
  class:compact={board.compact}
  data-drag-host
  use:drag.dropzone={{
    target: { kind: "board", boardId: board.id },
    accepts: ["list"],
    axis: "horizontal",
  }}
  use:drag.autoscroll={{ axis: "horizontal" }}
>
  <!-- A Column is the Board's drop entry for a dragged List (data-drag-id), so it carries its own id. -->
  {#each columns as column (column.id)}
    <div
      class="column"
      data-drag-id={column.id}
      style:width="{widthOf(column.id)}px"
    >
      {#each column.lists as list (list.id)}
        <ListView {list} />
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
  <div class="add-list">
    {#if columns.length === 0 && !adding}
      <p class="empty">This board has no lists yet.</p>
    {/if}
    {#if adding}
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

<style>
  .board {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    box-sizing: border-box;
    height: 100%;
    padding: var(--space-3);
    overflow-x: auto;
  }

  /* As tall as the Board, so that a List's max-height of 100% is the Board's height, as it was without Columns. */
  .column {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-3);
    align-self: stretch;
    min-height: 0;
    position: relative;
  }

  /* On the Column's right edge, in the gap between Columns, like the panels' separators. */
  .resize {
    position: absolute;
    top: 0;
    right: calc(-1 * var(--space-3) / 2 - var(--resize-handle-width) / 2);
    bottom: 0;
    z-index: 1;
    width: var(--resize-handle-width);
    cursor: col-resize;
    touch-action: none;
  }

  .resize:hover,
  .resize:focus-visible {
    background: var(--color-border);
  }

  .add-list {
    flex: none;
    width: var(--list-width);
  }

  .empty {
    margin: 0 0 var(--space-3);
    color: var(--color-text-muted);
  }
</style>
