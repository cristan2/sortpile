<script lang="ts">
  import type { UnreadableSite } from "../previews/face.svelte.ts";

  /**
   * The warning chip of a bare Item of a site whose pages can't be read (§7.3): it says why the Item stays
   * bare, and what to do. The caller decides whether it shows (`bareUnreadableSite`): a Card mounts it only
   * then, as mounting costs.
   */
  let { site }: { site: UnreadableSite } = $props();
</script>

<span
  class="unreadable-chip"
  role="img"
  aria-label="{site.name} page can't be read: {site.advice}"
  title={site.advice}
>
  ⚠ {site.name}
</span>

<style>
  .unreadable-chip {
    flex: none;
    font-size: var(--font-size-small);
    color: var(--color-danger, inherit);
  }
</style>
