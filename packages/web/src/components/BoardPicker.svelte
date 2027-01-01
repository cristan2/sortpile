<script lang="ts">
  import {
    exportMarkdown,
    exportText,
    type Board,
    type CardColor,
    type Id,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { getDrag } from "../drag/context.ts";
  import { boardFileName, download } from "../files.ts";
  import { reorderShortcut } from "../keyboard.ts";
  import { displayName } from "../names.ts";
  import { getShareLinks } from "../share/shareLinks.ts";
  import { endingLinksText } from "../share/text.ts";
  import { getStore } from "../state/store.svelte.ts";
  import BoardSettingsDialog from "./BoardSettingsDialog.svelte";
  import Menu from "./Menu.svelte";
  import ShareDialog from "./ShareDialog.svelte";
  import TextField from "./TextField.svelte";

  /**
   * The Board picker of §7.1: the open Board's name, which opens the list of the Boards, to switch, lock
   * (§3.6), set up, delete (with confirmation), reorder and create them; then the open Board's Share links
   * (§13.5) and Export (§11.4, §11.5). A Board's row drags to reorder (§8), or moves with Alt+↑/↓. A locked
   * Board can't be deleted. With no Board open there is no picker, only a dialog that was left open.
   */
  let {
    board,
    onpreviewcolor,
  }: {
    /** The open Board. */
    board: Board | undefined;
    /** A Board colour picked in its settings and not saved yet, or null once they close. */
    onpreviewcolor: (
      preview: { boardId: Id; color: CardColor | null } | null,
    ) => void;
  } = $props();

  const store = getStore();
  const shareLinks = getShareLinks();
  const drag = getDrag();

  const settings = $derived(store.state.settings);
  const boards = $derived(
    settings.boardOrder.flatMap((id) => store.state.boards[id] ?? []),
  );

  /** The Board whose deletion awaits confirmation. */
  let confirmingDelete: Id | null = $state(null);
  let creating = $state(false);

  // The dialogs live outside the menu, so that they stay when it closes.
  let menu: Menu | undefined = $state();
  /** The Board whose settings are open. They close with it, should another tab delete it. */
  let settingsBoardId: Id | null = $state(null);
  const settingsBoard = $derived(
    settingsBoardId === null ? undefined : store.state.boards[settingsBoardId],
  );
  let shareDialog: ShareDialog;

  const formats = [
    {
      label: "Markdown",
      write: exportMarkdown,
      extension: "md",
      type: "text/markdown",
    },
    { label: "Text", write: exportText, extension: "txt", type: "text/plain" },
  ];

  let panel: HTMLElement | undefined;

  /** A question or a field left open doesn't wait for the next opening, when a second Enter would delete. */
  function forgetOnClose(element: HTMLElement): () => void {
    panel = element;
    return () => {
      panel = undefined;
      confirmingDelete = null;
      creating = false;
    };
  }

  /** Focuses `selector` in the panel when the control that had the focus is gone. */
  async function keepFocus(selector: string): Promise<void> {
    await tick();
    if (document.activeElement === document.body)
      panel?.querySelector<HTMLElement>(selector)?.focus();
  }

  const inRow = (id: Id, selector: string) =>
    `[data-drag-id="${CSS.escape(id)}"] ${selector}`;

  function endCreating(): void {
    creating = false;
    void keepFocus(".new-board");
  }

  function create(name: string): void {
    store.createBoard(name);
    endCreating();
  }

  function askToDelete(board: Board): void {
    confirmingDelete = board.id;
    void keepFocus(inRow(board.id, ".cancel"));
  }

  function cancelDelete(board: Board): void {
    confirmingDelete = null;
    void keepFocus(inRow(board.id, ".delete"));
  }

  function open(board: Board, close: () => void): void {
    store.openBoard(board.id);
    close();
    menu?.focus();
  }

  function openSettings(board: Board, close: () => void): void {
    close();
    // The dialog gives it the focus back.
    menu?.focus();
    settingsBoardId = board.id;
  }

  // Gone by another tab, the Board takes its settings along: they don't open again should it come back.
  $effect(() => {
    if (settingsBoardId !== null && settingsBoard === undefined) {
      closeSettings();
      // Removed and not closed, the dialog gives no focus back.
      menu?.focus();
    }
  });

  function closeSettings(): void {
    settingsBoardId = null;
    onpreviewcolor(null);
  }

  /** Alt+↑/↓ moves a Board one place, and its name keeps the focus. */
  async function onkeydown(event: KeyboardEvent, board: Board, index: number) {
    const step = reorderShortcut(event, "vertical");
    if (step === null) return;
    event.preventDefault();
    const toIndex = index + step;
    if (toIndex < 0 || toIndex >= boards.length) return;
    store.do({ kind: "reorderBoards", boardId: board.id, toIndex });
    await tick();
    panel?.querySelector<HTMLElement>(inRow(board.id, ".name"))?.focus();
  }

  function remove(board: Board): void {
    confirmingDelete = null;
    store.do({ kind: "deleteBoard", boardId: board.id });
    void keepFocus(".name");
  }

  /** Runs a command for the open Board. The button takes the focus, which a dialog gives back. */
  function run(close: () => void, command: () => void): void {
    close();
    menu?.focus();
    command();
  }

  export function focus(): void {
    menu?.focus();
  }
</script>

{#if board !== undefined}
  {@const { id, name, locked } = board}
  <Menu bind:this={menu} heading title={`${displayName(name)}\nSwitch boards`}>
    {#snippet trigger()}
      <span class="trigger">
        <span class="open-name">{displayName(name)}</span>
        {#if locked}
          <span role="img" aria-label="Locked">🔒</span>
        {/if}
      </span>
    {/snippet}
    {#snippet children(close)}
      <div class="boards" {@attach forgetOnClose}>
        <ul
          use:drag.dropzone={{
            target: { kind: "boards" },
            accepts: ["board"],
            axis: "vertical",
          }}
        >
          {#each boards as row, index (row.id)}
            <!-- Keys come from the row's buttons; Alt+↑/↓ reorders. -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li
              use:drag.draggable={{
                source: { kind: "board", boardId: row.id },
              }}
              onkeydown={(event) => onkeydown(event, row, index)}
            >
              {#if confirmingDelete === row.id}
                <span class="question">
                  Delete “{row.name}”?{endingLinksText(
                    shareLinks.of(row.id).length,
                  )}
                </span>
                <button class="danger" onclick={() => remove(row)}>
                  Delete board
                </button>
                <button class="cancel" onclick={() => cancelDelete(row)}>
                  Cancel
                </button>
              {:else}
                <button
                  class="plain name"
                  aria-current={row.id === settings.activeBoardId}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  onclick={() => open(row, close)}
                >
                  {displayName(row.name)}
                </button>
                <button
                  class="plain icon lock"
                  aria-label="Lock board: {row.name}"
                  aria-pressed={row.locked === true}
                  title={row.locked
                    ? "This board is locked: its lists and cards can't change. Click to unlock"
                    : "Lock this board, so that its lists and cards can't change by accident"}
                  onclick={() =>
                    store.do({
                      kind: "setBoardLocked",
                      boardId: row.id,
                      locked: !row.locked,
                    })}
                >
                  {row.locked ? "🔒" : "🔓"}
                </button>
                <button
                  class="plain icon"
                  aria-label="Board settings: {row.name}"
                  title="Board settings"
                  onclick={() => openSettings(row, close)}
                >
                  <!-- Drawn, as ⚙ turns into an emoji on some phones. -->
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path
                      d="M6.7 2.9L6.8 0.8L9.2 0.8L9.3 2.9L10.7 3.4L12.2 2L14 3.8L12.6 5.3L13.1 6.7L15.2 6.8L15.2 9.2L13.1 9.3L12.6 10.7L14 12.2L12.2 14L10.7 12.6L9.3 13.1L9.2 15.2L6.8 15.2L6.7 13.1L5.3 12.6L3.8 14L2 12.2L3.4 10.7L2.9 9.3L0.8 9.2L0.8 6.8L2.9 6.7L3.4 5.3L2 3.8L3.8 2L5.3 3.4ZM8 5.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5Z"
                      fill="currentColor"
                      fill-rule="evenodd"
                    />
                  </svg>
                </button>
                <!-- Hidden, not left out, so that the rows' buttons line up. -->
                <button
                  class="plain icon danger delete"
                  class:absent={row.locked}
                  aria-label="Delete {row.name}"
                  onclick={() => askToDelete(row)}
                >
                  ✕
                </button>
              {/if}
            </li>
          {/each}
        </ul>
        <div class="new">
          {#if creating}
            <TextField
              label="New board name"
              placeholder="Board name"
              onsubmit={create}
              oncancel={endCreating}
            />
          {:else}
            <button
              class="plain create new-board"
              onclick={() => (creating = true)}
            >
              + New board
            </button>
          {/if}
        </div>
      </div>
      <div class="commands">
        <button
          class="plain"
          onclick={() => run(close, () => void shareDialog.show(id))}
        >
          Share board…
        </button>
        {#each formats as format (format.label)}
          <button
            class="plain"
            onclick={() =>
              run(close, () =>
                download(
                  boardFileName(name, format.extension),
                  format.write(store.state, id),
                  format.type,
                ),
              )}
          >
            Export board: {format.label}
          </button>
        {/each}
      </div>
    {/snippet}
  </Menu>
{/if}
{#if settingsBoard !== undefined}
  {@const { id } = settingsBoard}
  <BoardSettingsDialog
    board={settingsBoard}
    onpreview={(color) => onpreviewcolor({ boardId: id, color })}
    onclose={closeSettings}
  />
{/if}
<ShareDialog bind:this={shareDialog} />

<style>
  .trigger {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--font-size-title);
    font-weight: var(--font-weight-bold);
  }

  /* The sign of a dropdown, which a screen reader hears from `aria-expanded`. */
  .trigger::after {
    flex: none;
    content: "▾";
    content: "▾" / "";
  }

  .open-name,
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .boards {
    width: var(--menu-width);
    max-width: 100%;
    padding-bottom: var(--space-2);
    border-bottom: 1px solid var(--color-border);
  }

  .commands {
    display: flex;
    flex-direction: column;
    padding-top: var(--space-2);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li,
  .new {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .name,
  .new-board {
    flex: 1;
  }

  .name[aria-current="true"] {
    font-weight: var(--font-weight-bold);
  }

  .icon {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
  }

  .icon svg {
    width: 1em;
    height: 1em;
  }

  /* The two padlocks look much alike. */
  .lock[aria-pressed="false"]:not(:hover, :focus-visible) {
    opacity: var(--unlocked-opacity);
  }

  .absent {
    visibility: hidden;
  }

  .question {
    flex-basis: 100%;
    padding-inline: var(--space-3);
    overflow-wrap: anywhere;
  }

  :global([data-phone]) :is(.boards, .commands) button {
    min-height: var(--phone-button-size);
  }

  :global([data-phone]) .icon {
    min-width: var(--phone-button-size);
    padding-inline: 0;
  }
</style>
