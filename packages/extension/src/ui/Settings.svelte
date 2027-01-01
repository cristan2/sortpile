<script lang="ts">
  import { MY_PILE_ID, type Id } from "@sortpile/core";
  import { NO_BOARD } from "../destination.ts";
  import { keepBoardsCopy } from "../sortpile/boardsCopy.ts";
  import {
    OPTIONAL_FIELDS,
    readStored,
    writeStored,
    type Defaults,
    type OptionalField,
    type Stored,
  } from "../store/store.ts";
  import { openSortpile } from "../sortpile/openSortpile.ts";
  import Connection from "./Connection.svelte";
  import WaitingPages from "./WaitingPages.svelte";

  /** The extension's settings (SPEC §19.3): each change is kept at once. */

  /** The value of "Ask each time" in a select. */
  const ASK = "";

  let hasWaiting = $state(false);
  let stored = $state.raw<Stored>();
  const boards = $derived(stored?.boardsCopy?.boards ?? []);
  const defaults = $derived(stored?.defaults);
  /** A default that was deleted counts as missing (§19.3.2). */
  const boardId = $derived(
    defaults?.boardId === MY_PILE_ID ||
      boards.some(({ id }) => id === defaults?.boardId)
      ? defaults!.boardId!
      : ASK,
  );

  const load = async () => (stored = await readStored());

  // Another settings page, or sortpile's names read again.
  chrome.storage.onChanged.addListener(() => void load());
  void load().then(keepBoardsCopy);

  /** Changes the settings as they are now, one change at a time. */
  let latest = Promise.resolve();
  function changeStored(from: (stored: Stored) => Partial<Stored>): void {
    latest = latest.then(async () => writeStored(from(await readStored())));
  }

  const change = (from: (defaults: Defaults) => Defaults) =>
    changeStored(({ defaults }) => ({ defaults: from(defaults) }));

  const FIELD_LABELS: Readonly<Record<OptionalField, string>> = {
    note: "Note",
    userTags: "User tags",
    type: "Type",
    price: "Price",
  };

  const showField = (field: OptionalField, isShown: boolean) =>
    changeStored(({ shownFields }) => ({
      shownFields: OPTIONAL_FIELDS.filter((other) =>
        other === field ? isShown : shownFields.includes(other),
      ),
    }));

  const setBoard = (id: Id) =>
    change(({ listIds }) => ({ listIds, ...(id !== ASK && { boardId: id }) }));

  const setList = (board: Id, list: Id) =>
    change((defaults) => {
      const listIds = { ...defaults.listIds, [board]: list };
      if (list === ASK) delete listIds[board];
      return { ...defaults, listIds };
    });
</script>

{#if stored !== undefined}
  <main>
    <h1>sortpile extension settings</h1>
    <Connection pages="your pages" />
    <WaitingPages bind:hasWaiting />
    <p class="muted">
      The settings are kept in this browser only. sortpile doesn't sync them or
      put them in a Backup.
    </p>
    <label class="check">
      <input
        type="checkbox"
        checked={stored.showCard}
        onchange={({ currentTarget: { checked } }) =>
          changeStored(() => ({ showCard: checked }))}
      />
      Show the Card before saving
    </label>
    <fieldset>
      <legend>Also show, to fill in when you want to</legend>
      {#each OPTIONAL_FIELDS as field (field)}
        <label class="check">
          <input
            type="checkbox"
            checked={stored.shownFields.includes(field)}
            onchange={({ currentTarget }) =>
              showField(field, currentTarget.checked)}
          />
          {FIELD_LABELS[field]}
        </label>
      {/each}
    </fieldset>
    <label>
      Pile
      <!-- The only one that takes pages so far, so there is nothing to keep. -->
      <select>
        <option>My pile</option>
      </select>
    </label>
    <label>
      Board
      <select
        value={boardId}
        onchange={({ currentTarget }) => setBoard(currentTarget.value)}
      >
        <option value={ASK}>Ask each time</option>
        <option value={MY_PILE_ID}>{NO_BOARD}</option>
        {#each boards as board (board.id)}
          <option value={board.id}>
            {board.name}{board.locked ? " (locked)" : ""}
          </option>
        {/each}
      </select>
    </label>
    {#if stored.boardsCopy === undefined}
      <p>Open sortpile once to see your Boards here.</p>
      {#if !hasWaiting}
        <button onclick={openSortpile}>Open sortpile</button>
      {/if}
    {:else if boards.length > 0}
      <h2>List on each Board</h2>
      {#each boards as board (board.id)}
        {@const listId = stored.defaults.listIds[board.id]}
        <label>
          {board.name}
          <select
            value={board.lists.some(({ id }) => id === listId) ? listId : ASK}
            onchange={({ currentTarget }) =>
              setList(board.id, currentTarget.value)}
          >
            <option value={ASK}>Ask each time</option>
            {#each board.lists as list (list.id)}
              <option value={list.id}>{list.title}</option>
            {/each}
          </select>
        </label>
      {/each}
    {/if}
  </main>
{/if}

<style>
  main {
    max-width: var(--settings-width);
    margin: 0 auto;
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
  }

  label {
    width: 100%;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    overflow-wrap: anywhere;
  }

  .check {
    justify-content: flex-start;
  }

  .check input {
    flex: none;
    width: auto;
  }

  fieldset {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  select {
    flex: none;
    width: 50%;
  }
</style>
