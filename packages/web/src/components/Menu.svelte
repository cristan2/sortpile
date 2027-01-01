<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A button that opens a small panel below it, and moves focus to the panel's first control. Esc, a
   * click outside, or `close` from inside shuts it. The panel holds ordinary buttons and fields, reached
   * with Tab. A drag never starts from the panel when the menu sits in something draggable, such as a
   * List's header; a draggable inside the panel, such as a Board's row, still drags.
   */
  let {
    label,
    title,
    heading = false,
    align = "start",
    trigger,
    children,
  }: {
    /** The accessible name of the button, when its content doesn't say it. */
    label?: string;
    /** The button's tooltip. */
    title?: string;
    /** Whether the button is the page's heading. The panel stays out of it. */
    heading?: boolean;
    /** Which edge of the button the panel lines up with. */
    align?: "start" | "end";
    /** The button's visible content. */
    trigger: Snippet;
    children: Snippet<[close: () => void]>;
  } = $props();

  const panelId = $props.id();
  let open = $state(false);
  let root: HTMLElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();

  function close(): void {
    open = false;
  }

  /** Focuses the menu's button, e.g. before a command opens a dialog that gives the focus back. */
  export function focus(): void {
    button?.focus();
  }

  function focusFirst(panel: HTMLElement): void {
    panel.querySelector<HTMLElement>("button, input, select")?.focus();
  }

  function onpointerdown(event: PointerEvent): void {
    if (!open || root?.contains(event.target as Node)) return;
    // A field inside, such as a rename, saves on blur: blur it before it is removed, since not every
    // browser fires blur for a removed element.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && root?.contains(focused))
      focused.blur();
    close();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (open && event.key === "Escape") {
      close();
      button?.focus();
    }
  }
</script>

<svelte:window {onpointerdown} {onkeydown} />

{#snippet opener()}
  <button
    bind:this={button}
    class="plain"
    aria-label={label}
    {title}
    aria-expanded={open}
    aria-controls={panelId}
    onclick={() => (open = !open)}
  >
    {@render trigger()}
  </button>
{/snippet}

<div class="menu" bind:this={root}>
  {#if heading}
    <h1>{@render opener()}</h1>
  {:else}
    {@render opener()}
  {/if}
  {#if open}
    <div
      id={panelId}
      class="panel"
      class:end={align === "end"}
      data-no-drag
      {@attach focusFirst}
    >
      {@render children(close)}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
  }

  h1 > button {
    max-width: 100%;
  }

  .panel {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: var(--z-menu);
    box-sizing: border-box;
    min-width: var(--menu-min-width);
    max-width: var(--menu-width);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  /* The entries are the callers' buttons, which centre their text: line it up left, even when it wraps. */
  .panel :global(button) {
    text-align: start;
  }

  .panel.end {
    right: 0;
    left: auto;
  }
</style>
