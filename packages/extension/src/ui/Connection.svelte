<script lang="ts">
  import { isConnected } from "../sortpile/tabs.ts";

  /** Whether sortpile takes pages now, and if not, that they aren't lost (SPEC §19.4.7). */

  let {
    pages,
  }: {
    /** What is kept until then: "this page". */
    pages: string;
  } = $props();

  /** Undefined until it is known, which takes seconds when a tab at sortpile's address doesn't answer. */
  let connected = $state<boolean>();
  let lastCheck = 0;

  async function check(): Promise<void> {
    const id = ++lastCheck;
    const now = await isConnected();
    // An older check can end later.
    if (id === lastCheck) connected = now;
  }

  // A tab's address isn't told, so any that loaded or closed may have been sortpile's.
  chrome.tabs.onUpdated.addListener((_id, { status }) => {
    if (status === "complete") void check();
  });
  chrome.tabs.onRemoved.addListener(() => void check());
  void check();
</script>

<!-- sortpile may start or stop taking pages without its tab loading, as when the user signs in. -->
<svelte:window onfocus={check} />

<p class="muted" aria-live="polite">
  {#if connected !== undefined}
    <span class="dot" class:connected></span>{connected
      ? "Connected to sortpile"
      : `Not connected to sortpile. The extension will keep ${pages} until it is.`}
  {/if}
</p>

<style>
  p {
    /* Its line is there from the start, so that nothing moves as the text comes. */
    min-height: 1lh;
    font-size: var(--font-size-small);
  }

  .dot {
    display: inline-block;
    width: var(--dot-size);
    height: var(--dot-size);
    margin-right: var(--space-2);
    border-radius: 50%;
    background: var(--color-not-connected);
  }

  .connected {
    background: var(--color-connected);
  }
</style>
