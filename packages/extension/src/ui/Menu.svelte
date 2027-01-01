<script lang="ts">
  import {
    isHttpProtocol,
    MAX_NAME_LENGTH,
    MY_PILE_ID,
    type EntryPointBoard,
    type Id,
    type PageDestination,
  } from "@sortpile/core";
  import {
    choiceOf,
    choiceOnBoard,
    NO_BOARD,
    type Choice,
  } from "../destination.ts";
  import { tellBackground } from "../requests.ts";
  import { keepBoardsCopy } from "../sortpile/boardsCopy.ts";
  import { readStored, rememberPick, type Stored } from "../store/store.ts";
  import { openSortpile } from "../sortpile/openSortpile.ts";
  import WaitingPages from "./WaitingPages.svelte";

  /**
   * The small menu under the icon, with only what the defaults leave open (SPEC §19.1): the Board, then its List.
   * It closes with the choice, and the background script saves the page.
   */

  let hasWaiting = $state(false);
  let stored = $state.raw<Stored>();
  /** Undefined until the page and the defaults are known. */
  let choice = $state.raw<Exclude<Choice, { kind: "chosen" }>>();
  let tab: chrome.tabs.Tab | undefined;
  let cannotSave = $state(false);
  let isNamingList = $state(false);
  let isSaving = false;
  let newListTitle = $state("");

  const boards = $derived(stored?.boardsCopy?.boards);
  /** What was picked for the last page (§19.3.5). */
  const last = $derived(stored?.lastPicked);
  const board = $derived(
    choice?.kind === "ask-list" ? choice.board : undefined,
  );

  async function start(): Promise<void> {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!isHttpProtocol(URL.parse(tab?.url ?? "")?.protocol ?? "")) {
      cannotSave = true;
      return;
    }
    stored = await readStored();
    pick(choiceOf(stored));
    if ((await keepBoardsCopy()) === undefined) return;
    stored = await readStored();
    if (choice?.kind !== "ask-list") return;
    // The Board as it is now, unless it can't be picked any more.
    const { id } = choice.board;
    const now = boards?.find((other) => other.id === id && !other.locked);
    choice =
      now === undefined
        ? { kind: "ask-board" }
        : { kind: "ask-list", board: now };
  }

  function pick(next: Choice, boardId?: Id): void {
    if (next.kind === "chosen") void save(next.destination, boardId);
    else choice = next;
  }

  function pickBoard(picked: EntryPointBoard): void {
    if (stored !== undefined) pick(choiceOnBoard(stored, picked), picked.id);
  }

  /** Saves the page, and remembers the Board when it, or its List, was picked here. */
  async function save(
    destination?: PageDestination,
    boardId?: Id,
  ): Promise<void> {
    // The menu stays until the background script has started.
    if (isSaving) return;
    isSaving = true;
    await Promise.all([
      tellBackground({
        kind: "save",
        tabId: tab!.id!,
        ...(destination !== undefined && { destination }),
      }),
      boardId !== undefined && rememberPick(boardId, destination),
    ]);
    window.close();
  }

  function saveToNewList(event: SubmitEvent): void {
    event.preventDefault();
    const title = newListTitle.trim();
    if (title !== "" && board !== undefined)
      void save({ boardId: board.id, newListTitle: title }, board.id);
  }

  /** The arrows go through what can be picked, as Tab does. */
  function moveFocus(event: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    const all = [
      ...document.querySelectorAll<HTMLElement>("button:not(:disabled), input"),
    ];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all.at(at === -1 && step === -1 ? -1 : (at + step) % all.length)?.focus();
    event.preventDefault();
  }

  const focus = (element: HTMLElement) => element.focus();
  /** Focuses the last pick, or else the first thing that can be picked, each time the menu shows other ones. */
  const focusLast = (options: HTMLElement) =>
    (
      options.querySelector<HTMLElement>("button[data-last]:not(:disabled)") ??
      options.querySelector<HTMLElement>("button:not(:disabled)")
    )?.focus();

  void start();
</script>

<svelte:window onkeydown={moveFocus} />

<main>
  <WaitingPages bind:hasWaiting />
  {#if cannotSave}
    <p>This page can't be saved: its address isn't a web page's.</p>
  {:else if choice?.kind === "ask-board"}
    <h1>Save to…</h1>
    <div class="options" {@attach focusLast}>
      {#each boards ?? [] as option (option.id)}
        <button
          class="plain"
          disabled={option.locked}
          data-last={option.id === last?.boardId || undefined}
          onclick={() => pickBoard(option)}
        >
          {option.name}{option.locked ? " (locked)" : ""}
        </button>
      {/each}
      <button
        class="plain"
        data-last={last?.boardId === MY_PILE_ID || undefined}
        onclick={() => save(undefined, boards && MY_PILE_ID)}
      >
        {NO_BOARD}
      </button>
    </div>
    {#if boards === undefined}
      <p class="muted">Open sortpile once to see your Boards here.</p>
      {#if !hasWaiting}
        <button onclick={() => openSortpile().then(() => window.close())}>
          Open sortpile
        </button>
      {/if}
    {/if}
  {:else if board !== undefined}
    <h1>Save to {board.name}</h1>
    {#key board.id}
      <div class="options" {@attach focusLast}>
        {#each board.lists as list (list.id)}
          <button
            class="plain"
            data-last={list.id === last?.listIds[board.id] || undefined}
            onclick={() => save({ listId: list.id }, board.id)}
          >
            {list.title}
          </button>
        {/each}
        {#if isNamingList}
          <form onsubmit={saveToNewList}>
            <input
              aria-label="New List's title"
              placeholder="New List's title"
              maxlength={MAX_NAME_LENGTH}
              bind:value={newListTitle}
              {@attach focus}
            />
            <button>Save</button>
          </form>
        {:else}
          <button class="plain" onclick={() => (isNamingList = true)}>
            New List…
          </button>
        {/if}
      </div>
    {/key}
    <button
      class="plain"
      onclick={() => {
        isNamingList = false;
        choice = { kind: "ask-board" };
      }}
    >
      ‹ Other Boards, or none
    </button>
  {/if}
  {#if cannotSave || choice !== undefined}
    <button
      class="plain muted"
      onclick={() => chrome.runtime.openOptionsPage()}
    >
      Settings…
    </button>
  {/if}
</main>

<style>
  main {
    box-sizing: border-box;
    width: var(--menu-width);
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  h1 {
    overflow-wrap: anywhere;
  }

  .options {
    display: flex;
    flex-direction: column;
    max-height: var(--menu-list-height);
    overflow-y: auto;
  }

  main button.plain {
    text-align: left;
    overflow-wrap: anywhere;
    /* A scrolling box cuts what is outside it. */
    outline-offset: -2px;
  }

  form {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2);
  }

  input {
    flex: 1;
    min-width: 0;
  }
</style>
