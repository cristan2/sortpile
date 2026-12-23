<script lang="ts">
  import type { AriaAttributes } from "svelte/elements";

  /**
   * A text search (§7.1, §7.2). While it holds text, an ✕ at its end clears it, as Esc does. As wide as
   * what holds it.
   */
  let {
    value = $bindable(),
    label,
    placeholder,
    keyshortcuts,
    leaveOnEscape = false,
  }: {
    value: string;
    /** The accessible name. */
    label: string;
    placeholder: string;
    keyshortcuts?: AriaAttributes["aria-keyshortcuts"];
    /** Esc also leaves the box; otherwise it only clears it, and does nothing else while it holds text. */
    leaveOnEscape?: boolean;
  } = $props();

  let input: HTMLInputElement | undefined = $state();

  export function focus(): void {
    input?.focus();
    input?.select();
  }

  function clear(): void {
    value = "";
    // The ✕ is gone now, and the focus with it.
    input?.focus();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (leaveOnEscape) {
      event.preventDefault();
      value = "";
      input?.blur();
    } else if (value !== "") {
      event.stopPropagation();
      value = "";
    }
  }
</script>

<div class="search-box">
  <input
    bind:this={input}
    bind:value
    type="search"
    aria-label={label}
    aria-keyshortcuts={keyshortcuts}
    {placeholder}
    {onkeydown}
  />
  {#if value !== ""}
    <button
      type="button"
      class="plain"
      aria-label="Clear search"
      title="Clear search"
      onclick={clear}
    >
      ✕
    </button>
  {/if}
</div>

<style>
  .search-box {
    position: relative;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    padding-inline-end: var(--search-clear-width);
  }

  /* The browser's own ✕ shows only on hover or focus, and not in every browser. */
  input::-webkit-search-cancel-button {
    display: none;
  }

  button {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 0;
    width: var(--search-clear-width);
    padding: 0;
    color: var(--color-text-muted);
  }
</style>
