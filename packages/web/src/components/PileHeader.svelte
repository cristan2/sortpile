<script lang="ts">
  import { isCustomCardColor, type CardColor, type Id } from "@sortpile/core";
  import type { Snippet } from "svelte";
  import { getDrag } from "../drag/context.ts";
  import { moveToPile } from "../state/pileMoves.ts";
  import { getStore } from "../state/store.svelte.ts";
  import { colorStyle } from "../colorStyle.ts";
  import Logo from "./Logo.svelte";

  /**
   * The header row of a Pile (§7.2), in its Pile colour (§7.7): in the panel, and over what the search of
   * all Piles found in it. A click anywhere on its name opens and closes the Pile, or its matches. A row of
   * another Own pile drops on an Own pile's (§8.3).
   */
  let {
    id,
    name,
    logo = false,
    mark,
    color,
    expanded,
    count,
    detail,
    movable = false,
    sticky,
    onclick,
    onkeydown,
    children,
  }: {
    /** The Pile's id. */
    id: Id;
    name: string;
    /** Shows the logo before the name: My pile's icon. */
    logo?: boolean;
    /** Said after the name: that it is the Default Pile (§4.9). */
    mark?: string | undefined;
    /** The Pile colour as it shows, `null` for none. */
    color: CardColor | null;
    expanded: boolean;
    /** Shows in parentheses after the name, on one line, unless there is a `detail`. */
    count: number;
    /** The open Pile's counts in words, in place of `count`. */
    detail?: string | undefined;
    /** Whether it drags its Pile (§8.5), which its cursor shows. */
    movable?: boolean;
    /** Stays at the top while the rows under it scroll by, so that a click closes them from anywhere in them. */
    sticky?: "always" | "phone" | undefined;
    onclick: () => void;
    /** A key pressed on the name. */
    onkeydown?: (event: KeyboardEvent) => void;
    /** What follows the name: the open Pile's menu. */
    children?: Snippet;
  } = $props();

  const store = getStore();
  const drag = getDrag();
</script>

<div
  class="header-row"
  class:movable
  class:sticky={sticky === "always"}
  class:phone-sticky={sticky === "phone"}
  class:colored={color !== null}
  class:custom={isCustomCardColor(color)}
  style={colorStyle("pile", color)}
  use:drag.dropzone={{
    target: { kind: "pile", pileId: id },
    accepts: ["item"],
    axis: "vertical",
    whole: true,
    takes: (source) =>
      source.kind === "item" &&
      moveToPile(store.state, source.itemId, source.pileId, id) !== null,
  }}
>
  <button
    class="plain header"
    class:one-line={detail === undefined}
    aria-expanded={expanded}
    aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
    title={name}
    {onclick}
    {onkeydown}
  >
    {#if logo}<span class="icon"><Logo /></span>{/if}
    <!-- On one line, the name is cut with an ellipsis and the count always shows (§7.2). -->
    <span class="name">{name}</span>
    {#if mark !== undefined}<span class="mark">{mark}</span>{/if}
    <span class="counts">{detail ?? `(${count})`}</span>
  </button>
  {@render children?.()}
</div>

<style>
  .header-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
  }

  .header-row :global(.menu) {
    flex: none;
  }

  /* The whole row tints, its menu too, as a List's header does; the name adds no highlight of its own. */
  .header-row:hover {
    box-shadow: var(--draggable-hover-shadow);
  }

  .header-row .header:hover {
    background: none;
  }

  /* The Pile colour (§7.7). The drag ghost is a copy of the row, so it has the colour too. */
  .header-row.colored {
    background: var(--pile-bg);
  }

  /* A custom colour: the row, its menu included, takes its black or white text, as a List's header does
     (see `ListView`). A hovered menu button keeps the colour, so a border is its cue. */
  .header-row.custom {
    --color-text: var(--pile-fg);
    --color-text-muted: var(--pile-fg);
    --color-accent: var(--pile-fg);
    --color-danger: var(--pile-fg);
    --color-surface: var(--pile-bg);
    --color-surface-hover: var(--pile-bg);
    color: var(--pile-fg);
  }

  .header-row.custom :global(.menu button:hover) {
    border-color: var(--hover-control-border);
  }

  /* Inside the button: around it, the outline would be on the panel's surface, where white can vanish. */
  .header-row.custom :global(:focus-visible) {
    outline-color: var(--pile-fg);
    outline-offset: -2px;
  }

  /* The theme's tint can vanish into a custom colour, so it goes towards the text's black or white. */
  .header-row.custom:hover {
    box-shadow: inset 0 0 0 100vmax
      color-mix(in srgb, var(--pile-fg) var(--card-hover-tint-mix), transparent);
  }

  /* The row drags the Pile (§8.10): its name, which a click opens and closes, shows it too. */
  .header-row.movable,
  .movable .header {
    cursor: grab;
  }

  .header {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    text-align: start;
  }

  /* On a Pile colour it takes the row's text colour. */
  .icon {
    flex: none;
    align-self: center;
    color: var(--color-logo);
  }

  .colored .icon {
    color: inherit;
  }

  /* The name stays beside it, and the open row's counts at the far end. */
  .icon + .name {
    margin-inline-end: auto;
  }

  .one-line .icon + .name {
    margin-inline-end: 0;
  }

  /* Beside the name too, which then leaves the free space to it. */
  .mark {
    flex: none;
    margin-inline-end: auto;
    padding-inline: var(--space-1);
    border: 1px solid currentcolor;
    border-radius: var(--radius);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .name:has(+ .mark),
  .one-line .mark {
    margin-inline-end: 0;
  }

  .one-line {
    flex-wrap: nowrap;
    justify-content: flex-start;
  }

  .one-line .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .one-line .counts {
    flex: none;
  }

  .name {
    font-weight: var(--font-weight-bold);
  }

  .counts {
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  /* An opaque background, so that the rows don't show through. */
  .sticky,
  :global([data-phone]) .phone-sticky {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--pile-bg, var(--color-surface));
  }

  /* Inside the button: what scrolls the rows cuts off an outline around it. */
  .sticky .header:focus-visible {
    outline-offset: -2px;
  }
</style>
