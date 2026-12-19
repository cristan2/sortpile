<script lang="ts">
  import { safeHref } from "./links.ts";

  /** A URL as text, clickable only when it is an http or https one. */
  let { url }: { url: string } = $props();
  const href = $derived(safeHref(url));
</script>

{#if href === undefined}
  <span>{url}</span>
{:else}
  <a {href} target="_blank" rel="noopener noreferrer">{url}</a>
{/if}
