<script lang="ts">
  import { displayName } from "../names.ts";
  import TextField from "./TextField.svelte";

  /**
   * A name shown as text; clicking it edits it in place (§3.2). Enter or leaving saves, Esc cancels. On a
   * locked Board (§3.6) it is only text.
   */
  let {
    value,
    label,
    onsave,
    keyshortcuts,
    locked = false,
  }: {
    value: string;
    /** The accessible name of the input, e.g. "List title". */
    label: string;
    /** Called with the new name, only when it changed. */
    onsave: (value: string) => void;
    /** Keys that act on the name's button, for `aria-keyshortcuts`. */
    keyshortcuts?: string;
    locked?: boolean;
  } = $props();

  let editing = $state(false);

  function save(text: string): void {
    editing = false;
    if (text !== value) onsave(text);
  }
</script>

{#if locked}
  <span class="name" title={displayName(value)}>{displayName(value)}</span>
{:else if editing}
  <TextField
    {value}
    {label}
    submitOnBlur
    onsubmit={save}
    oncancel={() => (editing = false)}
  />
{:else}
  <button
    class="plain name"
    title={`${displayName(value)}\nClick to rename`}
    aria-keyshortcuts={keyshortcuts}
    onclick={() => (editing = true)}
  >
    {displayName(value)}
  </button>
{/if}

<style>
  /* As tall as the button it stands in for, so that locking moves nothing. */
  span.name {
    display: block;
    padding-block: var(--space-1);
    border: 1px solid transparent;
  }

  .name {
    max-width: 100%;
    overflow: hidden;
    padding-inline: var(--space-2);
    font-weight: var(--font-weight-bold);
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
