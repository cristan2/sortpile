<script lang="ts">
  import { isUserBusy } from "../sync/browser.ts";
  import { reasonOf } from "../errors.ts";
  import { HOLD_INTERVAL_MS, type Keep } from "../sync/runner.ts";
  import { getSync } from "../sync/sync.svelte.ts";

  /**
   * Asks which copy to keep, the first time (§17.1.3) and in a conflict (§17.5). It opens by itself once
   * the user isn't in the middle of something, and closes when the conflict is over. When another
   * tab ended it, that is at this tab's next check.
   */
  const sync = getSync();

  let dialog: HTMLDialogElement;
  /** The dialog can't be left while a choice is carried out, or a failure would go unseen. */
  let working = $state(false);
  let problem = $state("");

  const asking = $derived(
    sync.link === "linked" &&
      sync.status.kind === "conflict" &&
      !sync.status.later,
  );

  $effect(() => {
    if (!asking) {
      if (!working && problem === "") dialog.close();
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      if (dialog.open) return;
      if (isUserBusy(document)) timer = setTimeout(open, HOLD_INTERVAL_MS);
      else dialog.showModal();
    };
    open();
    return () => clearTimeout(timer);
  });

  async function keep(choice: Keep): Promise<void> {
    working = true;
    problem = "";
    await sync.keep(choice);
    if (sync.status.kind === "failed")
      problem = `Your choice could not be carried out${reasonOf(sync.status.error)}. You are asked again at the next sync.`;
    else if (sync.status.kind === "conflict")
      problem =
        "The synced copy has just changed again, so nothing was replaced. Please choose again.";
    working = false;
  }

  /** Every way of leaving the dialog without a choice puts it off. */
  function onclose(): void {
    problem = "";
    if (asking && !working) sync.decideLater();
  }

  /** Esc. Stopped at the key as well, since a browser may not let a second `cancel` be prevented. */
  function holdOpen(event: Event): void {
    if (working) event.preventDefault();
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape") holdOpen(event);
  }}
/>

<dialog
  bind:this={dialog}
  aria-labelledby="sync-title"
  oncancel={holdOpen}
  {onclose}
>
  <h2 id="sync-title">Which copy do you want to keep?</h2>
  {#if problem !== ""}
    <p role="alert">{problem}</p>
  {/if}
  {#if asking || working}
    <p>
      This browser and the synced copy in your Dropbox hold different data, and
      sortpile can’t merge them. The one you don’t keep is first saved to your
      downloads as a backup, which you can restore.
    </p>
  {/if}
  <div class="dialog-buttons">
    {#if asking || working}
      <!-- First, so that it has the focus when the dialog opens. -->
      <button disabled={working} onclick={() => dialog.close()}>
        Decide later
      </button>
      <button disabled={working} onclick={() => keep("synced-copy")}>
        Keep the synced copy
      </button>
      <button disabled={working} onclick={() => keep("this-browser")}>
        Keep this browser’s data
      </button>
    {:else}
      <button onclick={() => dialog.close()}>Close</button>
    {/if}
  </div>
</dialog>

<style>
  .dialog-buttons {
    flex-wrap: wrap;
  }
</style>
