<script lang="ts">
  import {
    activeFilters,
    withFilterChoice,
    type Filter,
    type FilterField,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { chipText } from "../filterNames.ts";

  /**
   * A filter's active fields as chips, then "Clear filters" (§10.2). A click on a chip turns its field Off.
   * It shows nothing while no field is active, and has no box of its own: the caller lays the chips out.
   */
  let {
    filter,
    onchange,
    oncleared,
  }: {
    filter: Filter;
    onchange: (filter: Filter) => void;
    /** The last chip went, and the focus with it: the caller gives it a place. */
    oncleared: () => void;
  } = $props();

  let chips: HTMLElement | undefined = $state();

  async function change(changed: Filter): Promise<void> {
    onchange(changed);
    await tick();
    if (changed === null) oncleared();
  }

  /** The chip after the one turned off takes the focus, or "Clear filters" after the last. */
  async function turnOff(field: FilterField, index: number): Promise<void> {
    await change(withFilterChoice(filter, field, null));
    chips?.querySelectorAll("button")[index]?.focus();
  }
</script>

{#if filter !== null}
  <div class="chips" role="group" aria-label="Active filters" bind:this={chips}>
    {#each activeFilters(filter) as [field, choice], index (field)}
      <button
        class="chip"
        title="Turn this filter off"
        onclick={() => turnOff(field, index)}
      >
        {chipText(field, choice)} <span aria-hidden="true">✕</span>
      </button>
    {/each}
    <button class="plain" onclick={() => change(null)}>Clear filters</button>
  </div>
{/if}

<style>
  .chips {
    display: contents;
  }

  button {
    padding: 0 var(--space-3);
    font-size: var(--font-size-small);
  }

  .chip {
    background: var(--color-found-bg);
  }

  .chip:hover {
    background: var(--color-surface-hover);
  }

  .chip span {
    color: var(--color-text-muted);
  }

  .plain {
    padding-inline: var(--space-2);
    text-decoration: underline;
  }

  :global([data-phone]) button {
    min-height: var(--phone-filter-height);
  }
</style>
