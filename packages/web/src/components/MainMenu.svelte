<script lang="ts">
  import {
    CURRENCIES,
    preferredCurrenciesOf,
    STORE_COUNTRIES,
    type Board,
    type Id,
    type Theme,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { getDrag } from "../drag/context.ts";
  import { reorderShortcut } from "../keyboard.ts";
  import { displayName } from "../names.ts";
  import { getShareLinks } from "../share/shareLinks.ts";
  import { endingLinksText } from "../share/text.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AboutDialog from "./AboutDialog.svelte";
  import DataCommands from "./DataCommands.svelte";
  import Menu from "./Menu.svelte";
  import RestoreDialog from "./RestoreDialog.svelte";
  import ShareDialog from "./ShareDialog.svelte";
  import SignedIn from "./SignedIn.svelte";
  import SourceSupportDialog from "./SourceSupportDialog.svelte";
  import TextField from "./TextField.svelte";

  /**
   * The main menu of §7.1: switch, rename, delete (with confirmation) and reorder Boards, and create one;
   * the theme, Store country and Preferred currencies settings; Backup, Restore, Sync, Export and Share
   * links; Source
   * support, Help and About; then how the person signed in (§7.10). A Board's row drags to reorder (§8),
   * or moves with Alt+↑/↓. A locked Board (§3.6) can't be renamed or deleted. Its button has a dot while the
   * user hasn't seen the version's notes.
   */
  let { onhelp }: { onhelp: () => void } = $props();

  const store = getStore();
  const shareLinks = getShareLinks();
  const drag = getDrag();

  const settings = $derived(store.state.settings);
  const preferredCurrencies = $derived(preferredCurrenciesOf(settings));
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
  let shareDialog: ShareDialog;
  let aboutDialog: AboutDialog;
  let sourceSupportDialog: SourceSupportDialog;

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

  let list: HTMLUListElement | undefined = $state();

  /** Alt+↑/↓ moves a Board one place, and its name keeps the focus. */
  async function onkeydown(event: KeyboardEvent, board: Board, index: number) {
    const step = reorderShortcut(event, "vertical");
    if (step === null) return;
    event.preventDefault();
    const toIndex = index + step;
    if (toIndex < 0 || toIndex >= boards.length) return;
    store.do({ kind: "reorderBoards", boardId: board.id, toIndex });
    await tick();
    list
      ?.querySelector<HTMLElement>(
        `[data-drag-id="${CSS.escape(board.id)}"] .name`,
      )
      ?.focus();
  }

  function remove(board: Board): void {
    confirmingDelete = null;
    store.do({ kind: "deleteBoard", boardId: board.id });
  }
</script>

<Menu bind:this={menu} label={store.hasNews ? "Menu, new version" : "Menu"}>
  {#snippet trigger()}
    <span class="trigger">
      ☰ Menu{#if store.hasNews}<span class="news-dot"></span>{/if}
    </span>
  {/snippet}
  {#snippet children(close)}
    <div class="boards">
      {#if boards.length > 0}
        <ul
          bind:this={list}
          use:drag.dropzone={{
            target: { kind: "boards" },
            accepts: ["board"],
            axis: "vertical",
          }}
        >
          {#each boards as board, index (board.id)}
            <!-- Keys come from the row's buttons; Alt+↑/↓ reorders. -->
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li
              use:drag.draggable={{
                source: { kind: "board", boardId: board.id },
              }}
              onkeydown={(event) => onkeydown(event, board, index)}
            >
              {#if renaming === board.id}
                <TextField
                  value={board.name}
                  label="Board name"
                  submitOnBlur
                  onsubmit={(name) => rename(board, name)}
                  oncancel={() => (renaming = null)}
                />
              {:else if confirmingDelete === board.id}
                <span class="question">
                  Delete “{board.name}”?{endingLinksText(
                    shareLinks.of(board.id).length,
                  )}
                </span>
                <button class="danger" onclick={() => remove(board)}>
                  Delete board
                </button>
                <button onclick={() => (confirmingDelete = null)}>
                  Cancel
                </button>
              {:else}
                <button
                  class="plain name"
                  aria-current={board.id === settings.activeBoardId}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  onclick={() => open(board, close)}
                >
                  {displayName(board.name)}
                </button>
                {#if board.locked}
                  <span
                    class="locked"
                    role="img"
                    aria-label="Locked"
                    title="Locked: unlock the board to rename or delete it"
                  >
                    🔒
                  </span>
                {:else}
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
          <button
            class="plain create new-board"
            onclick={() => (creating = true)}
          >
            + New board
          </button>
        {/if}
      </div>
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
    <label class="row">
      Store country
      <select
        value={store.storeCountry}
        onchange={(event) => store.setStoreCountry(event.currentTarget.value)}
      >
        {#each STORE_COUNTRIES as country (country.code)}
          <option value={country.code}>{country.name}</option>
        {/each}
      </select>
    </label>
    <div class="row preferred">
      <span id="preferred-currencies-label">Preferred currencies</span>
      <ul aria-labelledby="preferred-currencies-label">
        {#each preferredCurrencies as currency (currency)}
          <li>
            {currency}
            <button
              type="button"
              aria-label="Remove {currency}"
              onclick={() =>
                store.setPreferredCurrencies(
                  preferredCurrencies.filter((other) => other !== currency),
                )}
            >
              ✕
            </button>
          </li>
        {/each}
      </ul>
      <select
        aria-label="Add a preferred currency"
        value=""
        onchange={(event) => {
          store.addPreferredCurrency(event.currentTarget.value);
          event.currentTarget.value = "";
        }}
      >
        <option value="">Add…</option>
        {#each CURRENCIES.filter((c) => !preferredCurrencies.includes(c)) as currency (currency)}
          <option value={currency}>{currency}</option>
        {/each}
      </select>
    </div>
    <DataCommands
      close={() => {
        close();
        menu.focus();
      }}
      onrestore={() => restoreDialog.pick()}
      onshare={(boardId) => void shareDialog.show(boardId)}
      onsourcesupport={() => sourceSupportDialog.show()}
      {onhelp}
      onabout={() => aboutDialog.show()}
    />
    <SignedIn />
  {/snippet}
</Menu>
<RestoreDialog bind:this={restoreDialog} />
<ShareDialog bind:this={shareDialog} />
<SourceSupportDialog bind:this={sourceSupportDialog} />
<AboutDialog bind:this={aboutDialog} />

<style>
  .trigger {
    position: relative;
  }

  /* In the button's own padding, so that the top bar doesn't shift. */
  .trigger .news-dot {
    position: absolute;
    top: 0;
    left: 100%;
  }

  .boards {
    width: var(--menu-width);
    max-width: 100%;
    padding-bottom: var(--space-2);
    border-bottom: 1px solid var(--color-border);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .new-board {
    flex: 1;
    text-align: start;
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

  .locked {
    flex: none;
    padding-inline: var(--space-3);
  }

  .question {
    flex-basis: 100%;
    padding-inline: var(--space-3);
    overflow-wrap: anywhere;
  }

  .preferred {
    gap: var(--space-3);
    padding-inline: var(--space-3);
  }

  .preferred ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .preferred li {
    flex: none;
    min-height: 0;
  }

  label.row {
    gap: var(--space-3);
    padding-inline: var(--space-3);
  }
</style>
