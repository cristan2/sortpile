<script lang="ts">
  import type { Board, Id, Theme } from "@sortpile/core";
  import { displayName } from "../names.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AboutDialog from "./AboutDialog.svelte";
  import DataCommands from "./DataCommands.svelte";
  import Menu from "./Menu.svelte";
  import RestoreDialog from "./RestoreDialog.svelte";
  import TextField from "./TextField.svelte";

  /**
   * The boards menu of §7.1: switch, create, rename, delete (with confirmation) and reorder Boards, and
   * the theme setting, then Backup, Restore, Export and About. B5 adds reordering by dragging.
   */
  const store = getStore();

  const settings = $derived(store.state.settings);
  const boards = $derived(
    settings.boardOrder.flatMap((id) => store.state.boards[id] ?? []),
  );

  /** The Board whose row is a rename field, or whose deletion awaits confirmation. */
  let renaming: Id | null = $state(null);
  let confirmingDelete: Id | null = $state(null);
  let creating = $state(false);

  // The dialogs live outside the menu, so that they stay when it closes.
  let menu: Menu;
  let restoreDialog: RestoreDialog;
  let aboutDialog: AboutDialog;

  const themes: { value: Theme; label: string }[] = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];

  function create(name: string): void {
    creating = false;
    store.createBoard(name);
  }

  function open(board: Board, close: () => void): void {
    store.openBoard(board.id);
    close();
  }

  function rename(board: Board, name: string): void {
    renaming = null;
    if (name !== board.name)
      store.do({ kind: "renameBoard", boardId: board.id, name });
  }

  function move(board: Board, toIndex: number): void {
    store.do({ kind: "reorderBoards", boardId: board.id, toIndex });
  }

  function remove(board: Board): void {
    confirmingDelete = null;
    store.do({ kind: "deleteBoard", boardId: board.id });
  }
</script>

<Menu bind:this={menu} label="Boards">
  {#snippet trigger()}☰ Boards{/snippet}
  {#snippet children(close)}
    {#if boards.length > 0}
      <ul class="boards">
        {#each boards as board, index (board.id)}
          <li>
            {#if renaming === board.id}
              <TextField
                value={board.name}
                label="Board name"
                submitOnBlur
                onsubmit={(name) => rename(board, name)}
                oncancel={() => (renaming = null)}
              />
            {:else if confirmingDelete === board.id}
              <span class="question">Delete “{board.name}”?</span>
              <button class="danger" onclick={() => remove(board)}>
                Delete board
              </button>
              <button onclick={() => (confirmingDelete = null)}>Cancel</button>
            {:else}
              <button
                class="plain name"
                aria-current={board.id === settings.activeBoardId}
                onclick={() => open(board, close)}
              >
                {displayName(board.name)}
              </button>
              <button
                class="plain"
                aria-label="Move {board.name} up"
                disabled={index === 0}
                onclick={() => move(board, index - 1)}
              >
                ↑
              </button>
              <button
                class="plain"
                aria-label="Move {board.name} down"
                disabled={index === boards.length - 1}
                onclick={() => move(board, index + 1)}
              >
                ↓
              </button>
              <button
                class="plain"
                aria-label="Rename {board.name}"
                onclick={() => (renaming = board.id)}
              >
                ✎
              </button>
              <button
                class="plain danger"
                aria-label="Delete {board.name}"
                onclick={() => (confirmingDelete = board.id)}
              >
                ✕
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="row">
      {#if creating}
        <TextField
          label="New board name"
          placeholder="Board name"
          onsubmit={create}
          oncancel={() => (creating = false)}
        />
      {:else}
        <button class="plain" onclick={() => (creating = true)}>
          + New board
        </button>
      {/if}
    </div>
    <label class="row">
      Theme
      <select
        value={settings.theme}
        onchange={(event) => store.setTheme(event.currentTarget.value as Theme)}
      >
        {#each themes as theme (theme.value)}
          <option value={theme.value}>{theme.label}</option>
        {/each}
      </select>
    </label>
    <DataCommands
      close={() => {
        close();
        menu.focus();
      }}
      onrestore={() => restoreDialog.pick()}
      onabout={() => aboutDialog.show()}
    />
  {/snippet}
</Menu>
<RestoreDialog bind:this={restoreDialog} />
<AboutDialog bind:this={aboutDialog} />

<style>
  .boards {
    width: var(--menu-width);
    max-width: 100%;
    margin: 0;
    padding: 0 0 var(--space-2);
    border-bottom: 1px solid var(--color-border);
    list-style: none;
  }

  li,
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--top-bar-height);
  }

  .name {
    flex: 1;
    overflow: hidden;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .name[aria-current="true"] {
    font-weight: var(--font-weight-bold);
  }

  .question {
    flex-basis: 100%;
    padding-inline: var(--space-3);
    overflow-wrap: anywhere;
  }

  label.row {
    gap: var(--space-3);
    padding-inline: var(--space-3);
  }
</style>
