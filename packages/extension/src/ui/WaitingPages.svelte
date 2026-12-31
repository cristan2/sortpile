<script lang="ts">
  import { waitingText } from "../icon.ts";
  import { SORTPILE_PAGES } from "../manifest.ts";
  import { openSortpile } from "../sortpile/openSortpile.ts";
  import {
    readWaiting,
    removeWaiting,
    type WaitingPage,
  } from "../store/waiting.ts";

  /**
   * The pages that aren't in sortpile yet, with a way to open it and to remove each (SPEC §19.4.5). Nothing when none
   * waits, and the browser lets the extension reach sortpile.
   */

  let {
    hasWaiting = $bindable(false),
  }: {
    /** Whether it shows the button that opens sortpile. */
    hasWaiting?: boolean;
  } = $props();

  const SORTPILE = { origins: [...SORTPILE_PAGES[SORTPILE_MODE]] };

  let waiting = $state.raw<readonly WaitingPage[]>([]);
  /** Firefox lets the user take this away, and then sortpile is never found. */
  let canReach = $state(true);
  const refused = $derived(waiting.filter((page) => page.refused));
  const toSave = $derived(waiting.filter((page) => !page.refused));

  const load = async () => {
    waiting = await readWaiting();
    hasWaiting = toSave.length > 0;
    canReach = await chrome.permissions.contains(SORTPILE);
  };
  chrome.storage.onChanged.addListener(() => void load());
  void load();

  const titleOf = ({ page }: WaitingPage) =>
    page.manualPreview?.title || page.preview?.title || page.targetUrl;
</script>

{#snippet list(pages: readonly WaitingPage[])}
  <ul>
    {#each pages as entry (entry.page.id)}
      <li>
        <span title={entry.page.targetUrl}>{titleOf(entry)}</span>
        <button
          class="plain"
          aria-label="Remove {titleOf(entry)}"
          title="Remove from the extension"
          onclick={() => removeWaiting([entry.page.id])}
        >
          ✕
        </button>
      </li>
    {/each}
  </ul>
{/snippet}

{#if !canReach}
  <section>
    <p>The browser doesn't let the extension reach sortpile.</p>
    <button
      onclick={() => chrome.permissions.request(SORTPILE).then(() => load())}
    >
      Allow it
    </button>
  </section>
{/if}
{#if toSave.length > 0}
  <section aria-label="Waiting pages">
    <p><strong>{waitingText(toSave.length)}</strong></p>
    <button onclick={openSortpile}>Open sortpile</button>
    {@render list(toSave)}
  </section>
{/if}
{#if refused.length > 0}
  <section aria-label="Pages sortpile can't take">
    <p>
      sortpile can't take {refused.length === 1 ? "this page" : "these pages"}:
    </p>
    {@render list(refused)}
  </section>
{/if}

<style>
  section {
    box-sizing: border-box;
    width: 100%;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    border-left: var(--waiting-edge) solid var(--color-waiting);
    background: var(--color-surface-hover);
  }

  ul {
    box-sizing: border-box;
    width: 100%;
    max-height: var(--waiting-list-height);
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  li button {
    flex: none;
  }
</style>
