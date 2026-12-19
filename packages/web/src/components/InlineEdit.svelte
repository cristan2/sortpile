<script lang="ts">
  import { displayName } from "../names.ts";
  import TextField from "./TextField.svelte";

  /** A name shown as text; clicking it edits it in place (§3.2). Enter or leaving saves, Esc cancels. */
  let {
    value,
    label,
    onsave,
    keyshortcuts,
  }: {
    value: string;
    /** The accessible name of the input, e.g. "List title". */
    label: string;
    /** Called with the new name, only when it changed. */
    onsave: (value: string) => void;
    /** Keys that act on the name's button, for `aria-keyshortcuts`. */
    keyshortcuts?: string;
  } = $props();

  let editing = $state(false);

  function save(text: string): void {
    editing = false;
    if (text !== value) onsave(text);
  }
</script>

{#if editing}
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
