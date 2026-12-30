<script lang="ts">
  import {
    exportMarkdown,
    exportText,
    toBackup,
    version,
    type Id,
  } from "@sortpile/core";
  import { boardFileName, download, downloadBackup } from "../files.ts";
  import { getStore } from "../state/store.svelte.ts";
  import SyncCommands from "./SyncCommands.svelte";
  import WhatsNewLink from "./WhatsNewLink.svelte";

  /**
   * The main menu's commands: Backup, Restore, Sync (§17), Export of the open Board (§11.4, §11.5) and
   * its Share links (§13.5), then, past a line, the new version's notes while there is news (§7.1), Source
   * support (§7.11), Help (§7.9) and About.
   */
  let {
    close,
    onrestore,
    onshare,
    onsourcesupport,
    onhelp,
    onabout,
  }: {
    close: () => void;
    onrestore: () => void;
    onshare: (boardId: Id) => void;
    onsourcesupport: () => void;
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
    downloadBackup(toBackup(store.state));
  }
</script>

<div class="commands">
  <button class="plain" onclick={() => run(backup)}>Download backup</button>
  <button class="plain" onclick={() => run(onrestore)}>Restore backup…</button>
  <SyncCommands {run} />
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
    <button class="plain" onclick={() => run(() => onshare(board.id))}>
      Share board…
    </button>
  {/if}
  <hr />
  {#if store.hasNews}
    <WhatsNewLink onopen={close}>
      What's new in {version}
      <span class="news-dot"></span>
    </WhatsNewLink>
  {/if}
  <button class="plain" onclick={() => run(onsourcesupport)}>
    Source support
  </button>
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

  /* Looks like the commands around it. */
  .commands > :global(a) {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius);
    color: inherit;
    text-decoration: none;
  }

  .commands > :global(a:hover) {
    background: var(--color-surface-hover);
  }

  hr {
    width: 100%;
    margin: var(--space-2) 0;
    border: none;
    border-top: 1px solid var(--color-border);
  }
</style>
