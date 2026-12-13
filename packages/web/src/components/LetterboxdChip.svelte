<script lang="ts">
  import type { Item } from "@sortpile/core";
  import {
    isBareLetterboxd,
    LETTERBOXD_ADVICE,
  } from "../previews/face.svelte.ts";

  /** The warning chip of a bare Letterboxd Item (§7.3): it says why the Item stays bare, and what to do. */
  let { item }: { item: Item } = $props();
</script>

{#if isBareLetterboxd(item)}
  <span
    class="letterboxd-chip"
    role="img"
    aria-label="Letterboxd page can't be read: {LETTERBOXD_ADVICE}"
    title={LETTERBOXD_ADVICE}
  >
    ⚠ Letterboxd
  </span>
{/if}

<style>
  .letterboxd-chip {
    flex: none;
    font-size: var(--font-size-small);
    color: var(--color-danger, inherit);
  }
</style>
