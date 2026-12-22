<script lang="ts">
  import { getSync } from "../sync/sync.svelte.ts";
  import { statusText } from "../sync/text.ts";

  /**
   * Sync in the main menu (§17.6): "Sync with Dropbox…" while it is off, then where it stands and "Stop
   * syncing". `run` closes the menu, then runs a command.
   */
  let { run }: { run: (command: () => void) => void } = $props();

  const sync = getSync();
</script>

{#if sync.link === "none"}
  <button class="plain" onclick={() => run(() => void sync.turnOn())}>
    Sync with Dropbox…
  </button>
{:else}
  <div class="sync" role="group" aria-label="Sync with Dropbox">
    <p>
      Sync with Dropbox:
      {sync.link === "refused"
        ? "stopped, because Dropbox no longer lets sortpile in."
        : statusText(sync.status, sync.syncedAt, Date.now())}
    </p>
    {#if sync.link === "refused"}
      <button class="plain" onclick={() => run(() => void sync.turnOn())}>
        Link to Dropbox again…
      </button>
    {:else if sync.status.kind === "conflict"}
      <button class="plain" onclick={() => run(() => sync.decideNow())}>
        Choose which copy to keep…
      </button>
    {/if}
    <button class="plain" onclick={() => run(() => void sync.turnOff())}>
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
