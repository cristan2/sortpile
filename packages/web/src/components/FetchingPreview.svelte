<script lang="ts">
  import { FETCHING_PREVIEW } from "../previews/face.svelte.ts";

  /**
   * Stands where a bare Letterboxd, Goodreads or IMDb Item's warning chip would, while its catalog lookup still waits (§7.3).
   * Plain dim text: no spinner or animation (§1, §14.1).
   */
</script>

<span class="fetching">{FETCHING_PREVIEW}</span>

<style>
  .fetching {
    flex: none;
    font-size: var(--font-size-small);
    color: var(--color-text-muted);
  }
</style>
