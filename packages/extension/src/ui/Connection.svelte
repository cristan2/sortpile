<script lang="ts">
  import type { ExtensionRequest } from "../requests.ts";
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
  let checks = 0;
  let lastApplied = 0;

  async function check(): Promise<void> {
    // Seen by nobody: it is checked again as the user comes back.
    if (document.hidden) return;
    const id = ++checks;
    const now = await isConnected();
    // An older check can end later.
    if (id < lastApplied) return;
    lastApplied = id;
    connected = now;
  }
  const checkAgain = () => void check();

  // A tab's address isn't told, so any that loaded or closed may have been sortpile's.
  chrome.tabs.onUpdated.addListener((_id, { status }) => {
    if (status === "complete") checkAgain();
  });
  chrome.tabs.onRemoved.addListener(checkAgain);
  // sortpile can take pages only a while after its tab has loaded, and its bridge says when.
  chrome.runtime.onMessage.addListener((request: ExtensionRequest) => {
    if (request.kind === "sortpile-open") checkAgain();
  });
  // Firefox lets the user take the access to sortpile away.
  chrome.permissions.onAdded.addListener(checkAgain);
  chrome.permissions.onRemoved.addListener(checkAgain);
  checkAgain();
</script>

<svelte:window onfocus={checkAgain} />
<svelte:document onvisibilitychange={checkAgain} />

<p class="muted" aria-live="polite">
  {#if connected !== undefined}
    <span class="dot" class:connected></span>{connected
      ? "Connected to sortpile"
      : `Not connected to sortpile. The extension will keep ${pages} until it is.`}
  {/if}
</p>

<style>
  p {
    /* A line is there from the start, so that "Connected" moves nothing as it comes. */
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
