<script lang="ts">
  import { LETTERBOXD_ADVICE } from "../previews/face.svelte.ts";

  /**
   * The warning chip of a bare Letterboxd Item (§7.3): it says why the Item stays bare, and what to do.
   * The caller decides whether it shows (`isBareLetterboxd`): a Card mounts it only then, as mounting costs.
   */
</script>

<span
  class="letterboxd-chip"
  role="img"
  aria-label="Letterboxd page can't be read: {LETTERBOXD_ADVICE}"
  title={LETTERBOXD_ADVICE}
>
  ⚠ Letterboxd
</span>

<style>
  .letterboxd-chip {
    flex: none;
    font-size: var(--font-size-small);
    color: var(--color-danger, inherit);
  }
</style>
