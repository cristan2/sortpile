<script lang="ts">
  import { tick } from "svelte";
  import { isUserBusy } from "../sync/browser.ts";
  import { getSync } from "../sync/sync.svelte.ts";
  import { statusText } from "../sync/text.ts";

  /**
   * Sync in the main menu (§17.6): "Sync with Dropbox…" while it is off, then where it stands, "Sync now"
   * and "Stop syncing". `run` closes the menu, then runs a command. "Sync now" leaves it open, as the
   * answer shows here.
   */
  let { run }: { run: (command: () => void) => void } = $props();

  const sync = getSync();

  /** Whether a sync asked for here has ended, since the menu was opened. */
  let isAnswered = $state(false);
  let syncButton: HTMLButtonElement | null | undefined = $state();
  let stopButton: HTMLButtonElement | undefined = $state();

  async function syncNow(): Promise<void> {
    if (await sync.syncNow()) isAnswered = true;
    await tick();
    // "Sync now" has gone when Sync is paused or refused, and the focus with it.
    if (!syncButton && document.activeElement === document.body)
      stopButton?.focus();
  }

  // The dialog that asks which copy to keep opens over the menu. Closing the menu first, and so before the
  // dialog's own effect, gives the dialog something to hand the focus back to. Not when the user has gone
  // on to a text field, which keeps the focus while the dialog waits (§17.5.2).
  $effect.pre(() => {
    const { syncing, status } = sync;
    if (
      syncing &&
      status.kind === "conflict" &&
      !status.later &&
      !isUserBusy(document)
    )
      run(() => {});
  });
</script>

{#if sync.link === "none"}
  <button class="plain" onclick={() => run(() => void sync.turnOn())}>
    Sync with Dropbox…
  </button>
{:else}
  <div class="sync" role="group" aria-label="Sync with Dropbox">
    <p aria-live="polite">
      Sync with Dropbox:
      {sync.link === "refused"
        ? "stopped, because Dropbox no longer lets sortpile in."
        : statusText(
            sync.status,
            sync.syncedAt,
            Date.now(),
            sync.syncing ? "running" : isAnswered ? "over" : "none",
          )}
    </p>
    {#if sync.link === "refused"}
      <button class="plain" onclick={() => run(() => void sync.turnOn())}>
        Link to Dropbox again…
      </button>
    {:else if sync.status.kind === "conflict"}
      <button class="plain" onclick={() => run(() => sync.decideNow())}>
        Choose which copy to keep…
      </button>
    {:else if sync.status.kind !== "newer-schema"}
      <button bind:this={syncButton} class="plain" onclick={syncNow}>
        Sync now
      </button>
    {/if}
    <button
      bind:this={stopButton}
      class="plain"
      onclick={() => run(() => void sync.turnOff())}
    >
      Stop syncing
    </button>
  </div>
{/if}

<style>
  .sync {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  p {
    margin: var(--space-1) 0;
    padding-inline: var(--space-3);
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  button {
    text-align: start;
  }
</style>
