<script lang="ts">
  import type { Id } from "@sortpile/core";
  import type { Pile } from "../state/piles.ts";

  /**
   * The checklist of the Piles a Board shows (§7.2): every Pile, ticked unless it is hidden, with "Select all" and
   * "Unselect all". Its user says what a tick does: at once in the Piles panel, on Save in the Board settings.
   */
  let {
    all,
    hiddenIds,
    onchange,
  }: {
    all: readonly Pick<Pile, "id" | "name">[];
    hiddenIds: readonly Id[];
    /** Called with every Pile hidden after a tick or a button. */
    onchange: (hiddenIds: readonly Id[]) => void;
  } = $props();

  function setShown(pileId: Id, show: boolean): void {
    const others = hiddenIds.filter((other) => other !== pileId);
    onchange(show ? others : [...others, pileId]);
  }
</script>

<div class="every-pile">
  <button type="button" class="plain" onclick={() => onchange([])}>
    Select all
  </button>
  <button
    type="button"
    class="plain"
    onclick={() => onchange(all.map((pile) => pile.id))}
  >
    Unselect all
  </button>
</div>
{#each all as pile (pile.id)}
  <label>
    <input
      type="checkbox"
      checked={!hiddenIds.includes(pile.id)}
      onchange={(event) => setShown(pile.id, event.currentTarget.checked)}
    />
    {pile.name}
  </label>
{/each}

<style>
  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-block: var(--space-1);
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  label:hover {
    background: var(--color-surface-hover);
  }

  input {
    flex: none;
  }

  .every-pile {
    display: flex;
    gap: var(--space-3);
    margin-bottom: var(--space-1);
  }

  .every-pile button {
    padding-inline: 0;
    text-decoration: underline;
  }

  /* Easier to tap, as in the filters' dropdown. */
  :global([data-phone]) label,
  :global([data-phone]) .every-pile button {
    min-height: var(--phone-filter-height);
  }
</style>
