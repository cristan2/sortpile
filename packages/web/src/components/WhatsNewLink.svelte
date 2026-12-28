<script lang="ts">
  import type { Snippet } from "svelte";
  import { RELEASES_URL } from "../seenVersion.ts";
  import { getStore } from "../state/store.svelte.ts";

  /** A link to the notes of every version, on GitHub (§12.9). Opening it marks them seen (§7.1). */
  let { onopen, children }: { onopen?: () => void; children: Snippet } =
    $props();

  const store = getStore();

  function opened(): void {
    store.markNewsSeen();
    onopen?.();
  }
</script>

<!-- A middle click opens it too, and is no `click`. -->
<a
  href={RELEASES_URL}
  target="_blank"
  rel="noreferrer"
  onclick={opened}
  onauxclick={(event) => event.button === 1 && opened()}
>
  {@render children()}
</a>
