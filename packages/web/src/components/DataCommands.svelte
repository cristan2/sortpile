<script lang="ts">
  import { exportMarkdown, exportText, toBackup } from "@sortpile/core";
  import { backupFileName, boardFileName, download } from "../files.ts";
  import { getStore } from "../state/store.svelte.ts";

  /** The boards menu's commands on data: Backup, Restore, Export of the open Board (§11.4, §11.5), Help (§7.9) and About. */
  let {
    close,
    onrestore,
    onhelp,
    onabout,
  }: {
    close: () => void;
    onrestore: () => void;
    onhelp: () => void;
    onabout: () => void;
  } = $props();

  const store = getStore();

  const board = $derived(
    store.state.boards[store.state.settings.activeBoardId ?? ""],
  );

  const formats = [
    {
      label: "Markdown",
      write: exportMarkdown,
      extension: "md",
      type: "text/markdown",
    },
    { label: "Text", write: exportText, extension: "txt", type: "text/plain" },
  ];

  function run(command: () => void): void {
    close();
    command();
  }

  function backup(): void {
    download(
      backupFileName(new Date()),
      toBackup(store.state),
      "application/json",
    );
  }
</script>

<div class="commands">
  <button class="plain" onclick={() => run(backup)}>Download backup</button>
  <button class="plain" onclick={() => run(onrestore)}>Restore backup…</button>
  {#if board !== undefined}
    {#each formats as format (format.label)}
      <button
        class="plain"
        onclick={() =>
          run(() =>
            download(
              boardFileName(board.name, format.extension),
              format.write(store.state, board.id),
              format.type,
            ),
          )}
      >
        Export board: {format.label}
      </button>
    {/each}
  {/if}
  <button class="plain" aria-keyshortcuts="?" onclick={() => run(onhelp)}>
    Help
  </button>
  <button class="plain" onclick={() => run(onabout)}>About</button>
</div>

<style>
  .commands {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    padding-top: var(--space-2);
    border-top: 1px solid var(--color-border);
  }

  button {
    text-align: start;
  }
</style>
