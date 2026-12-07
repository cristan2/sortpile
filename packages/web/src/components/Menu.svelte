<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * A button that opens a small panel below it. Esc, a click outside, or `close` from inside shuts it.
   * The panel holds ordinary buttons and fields, reached with Tab.
   */
  let {
    label,
    align = "start",
    trigger,
    children,
  }: {
    /** The accessible name of the button. */
    label: string;
    /** Which edge of the button the panel lines up with. */
    align?: "start" | "end";
    /** The button's visible content. */
    trigger: Snippet;
    children: Snippet<[close: () => void]>;
  } = $props();

  let open = $state(false);
  let root: HTMLElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();

  function close(): void {
    open = false;
  }

  function onpointerdown(event: PointerEvent): void {
    if (open && !root?.contains(event.target as Node)) close();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (open && event.key === "Escape") {
      close();
      button?.focus();
    }
  }
</script>

<svelte:window {onpointerdown} {onkeydown} />

<div class="menu" bind:this={root}>
  <button
    bind:this={button}
    class="plain"
    aria-label={label}
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    {@render trigger()}
  </button>
  {#if open}
    <div class="panel" class:end={align === "end"}>
      {@render children(close)}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
  }

  .panel {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 10;
    box-sizing: border-box;
    min-width: var(--menu-min-width);
    max-width: var(--menu-width);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  .panel.end {
    right: 0;
    left: auto;
  }
</style>
