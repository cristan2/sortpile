<script lang="ts">
  import { BackupError, fromBackup, type State } from "@sortpile/core";
  import { getStore } from "../state/store.svelte.ts";

  /**
   * Restore (§11.4): `pick` opens the file picker, then a dialog asks before all data is replaced, or
   * says why the file can't be restored.
   */
  const store = getStore();

  let input: HTMLInputElement;
  let dialog: HTMLDialogElement;
  /** The picked file's data, when it can be restored. */
  let backup: State | null = $state.raw(null);
  let fileName = $state("");
  let problem = $state("");

  export function pick(): void {
    input.click();
  }

  async function read(): Promise<void> {
    const file = input.files?.[0];
    // Emptied, so that picking the same file again is a change too.
    input.value = "";
    if (file === undefined) return;
    fileName = file.name;
    backup = null;
    problem = "";
    try {
      backup = fromBackup(await file.text());
    } catch (error) {
      if (!(error instanceof BackupError)) console.error(error);
      problem =
        error instanceof BackupError
          ? error.message
          : "The file could not be read.";
    }
    dialog.showModal();
  }

  async function restore(data: State): Promise<void> {
    // The button goes while the data is stored, so that it can't be pressed twice.
    backup = null;
    try {
      await store.restore(data);
      dialog.close();
    } catch (error) {
      console.error("sortpile could not restore a backup.", error);
      const reason = error instanceof Error ? ` (${error.message})` : "";
      problem = `The backup could not be saved${reason}. Your data has not changed.`;
    }
  }
</script>

<input
  bind:this={input}
  type="file"
  accept=".json,application/json"
  aria-label="Backup file"
  hidden
  onchange={read}
/>

<dialog bind:this={dialog} aria-labelledby="restore-title">
  <h2 id="restore-title">Restore backup</h2>
  {#if problem !== ""}
    <p role="alert">{problem}</p>
  {:else}
    <p>
      All current data will be replaced by the contents of “{fileName}”. This
      cannot be undone.
    </p>
  {/if}
  <div class="dialog-buttons">
    <!-- First, so that it has the focus when the dialog opens. -->
    <button onclick={() => dialog.close()}>
      {problem === "" ? "Cancel" : "Close"}
    </button>
    {#if backup !== null}
      {@const data = backup}
      <button class="danger" onclick={() => restore(data)}>
        Replace all data
      </button>
    {/if}
  </div>
</dialog>
