<script lang="ts">
  import {
    CURRENCIES,
    formatPrice,
    hasLookup,
    itemTypes,
    MAX_NAME_LENGTH,
    MAX_PAGE_NOTE_LENGTH,
    MAX_TITLE_LENGTH,
    MY_PILE_ID,
    parseMinorAmount,
    typeLabels,
    typeOfUrl,
    type PageDestination,
    type PlacedPage,
  } from "@sortpile/core";
  import { tick, untrack } from "svelte";
  import { editedPage, fieldsOf, type PageFields } from "../page/edited.ts";
  import { readTab, type TabPage } from "../page/readTab.ts";
  import { NO_BOARD, offeredPicks, pileFor, pilesOf } from "../destination.ts";
  import { tellBackground } from "../requests.ts";
  import { keepBoardsCopy } from "../sortpile/boardsCopy.ts";
  import { openSortpile } from "../sortpile/openSortpile.ts";
  import { askSortpile } from "../sortpile/tabs.ts";
  import {
    readStored,
    rememberPick,
    type OptionalField,
    type Stored,
  } from "../store/store.ts";
  import Connection from "./Connection.svelte";
  import TagsField from "./TagsField.svelte";
  import WaitingPages from "./WaitingPages.svelte";

  /**
   * The Card about to be saved, to change before it is (SPEC §19.5): its image, title and destination, and the
   * fields the user wants to see. The background script saves it, as this closes at once.
   */

  let {
    tab,
    initial,
  }: {
    /** The tab with the page. */
    tab: chrome.tabs.Tab | undefined;
    initial: Stored;
  } = $props();

  /** How long a save waits to hear whether the page is on a Board already (default). */
  const PLACED_WAIT_MS = 500;
  const NONE = "";
  /** The value of "New List…" in the select. No id has a space. */
  const NEW_LIST = "new list";

  let hasWaiting = $state(false);
  let stored = $state.raw(untrack(() => initial));
  /** As it was when this opened, so that a save in another window changes nothing here. */
  const lastPicked = untrack(() => offeredPicks(initial));
  /** Undefined until it is read. */
  let read = $state.raw<TabPage>();
  let cannotSave = $state(false);
  let fields = $state<PageFields>();
  /** The Cards that place this page already. Known only while sortpile is open. */
  let findingPlaced: Promise<unknown> = Promise.resolve();
  let placed = $state.raw<readonly PlacedPage[]>([]);
  let pickedPile = $state<string>();
  let pickedBoard = $state<string>();
  let pickedList = $state<string>();
  let newListTitle = $state("");
  /** Whether the user wants to pick the whole destination, and not only what the defaults leave open. */
  let isChanging = $state(false);
  /** A select that was shown stays, as the user may be in it when sortpile's answers fill it in. */
  let keepsBoard = $state(false);
  let keepsList = $state(false);
  let boardSelect = $state<HTMLSelectElement>();
  let form = $state<HTMLFormElement>();
  let priceInput = $state<HTMLInputElement>();
  let isSaving = false;

  const boards = $derived(stored.boardsCopy?.boards);
  /** What was picked, the default, or the last pick. One that is gone or locked counts as missing (§19.3.2). */
  const boardId = $derived(
    pickedBoard !== undefined
      ? usableBoard(pickedBoard)
      : usableBoard(stored.defaults.boardId) || usableBoard(lastPicked.boardId),
  );
  const asksBoard = $derived(
    isChanging || keepsBoard || usableBoard(stored.defaults.boardId) === NONE,
  );
  const board = $derived(boards?.find(({ id }) => id === boardId));
  const card = $derived(placed.find((card) => card.boardId === board?.id));
  /** The List that needs no question. A Card the user has sorted stays where it is, so it comes before the default. */
  const unpickedList = $derived(
    usableList(card?.listId) ||
      usableList(board && stored.defaults.listIds[board.id]),
  );
  const listId = $derived(
    pickedList === NEW_LIST
      ? NEW_LIST
      : pickedList !== undefined
        ? usableList(pickedList)
        : unpickedList || usableList(board && lastPicked.listIds[board.id]),
  );
  const asksList = $derived(isChanging || keepsList || unpickedList === NONE);
  /** The Pile picked for this save, or the default, which follows the Board (§19.3.4). */
  const pile = $derived(pileFor(stored.boardsCopy, board, pickedPile));
  /** Where the page goes, in one line: "My pile · Wishlist › To buy". */
  const destinationText = $derived.by(() => {
    if (boardId === MY_PILE_ID) return `${pile.name} · No Board`;
    const list =
      listId === NEW_LIST
        ? { title: newListTitle.trim() || "New List…" }
        : board?.lists.find(({ id }) => id === listId);
    const place = `${board?.name ?? ""}${list ? ` › ${list.title}` : ""}`;
    // A page on the Board already stays in the Pile it is in, which isn't known here (§18.6).
    if (card !== undefined) return place;
    return place === "" ? pile.name : `${pile.name} · ${place}`;
  });
  const canMove = $derived(card !== undefined && card.listId !== listId);

  const shows = (field: OptionalField) => stored.shownFields.includes(field);
  /** Only a new Card takes a note: not an Item alone, nor a Card that is there already. */
  const takesNote = $derived(boardId !== MY_PILE_ID && card === undefined);
  /** The images to step through, and "No image" after them. */
  const images = $derived([...(read?.images ?? []), undefined]);
  const imageAt = $derived(images.indexOf(fields?.imageUrl));
  const priceProblem = $derived(
    fields !== undefined &&
      fields.amount.trim() !== "" &&
      parseMinorAmount(fields.amount, fields.currency) === undefined
      ? "Type an amount such as 39.99."
      : "",
  );
  /** What the page says of itself, under the title. The Price only while no field holds it. */
  const details = $derived(
    [
      read?.page.preview?.site,
      read?.page.preview?.price !== undefined &&
      (!shows("price") || fieldsOf(read.page).amount === "")
        ? formatPrice(read.page.preview.price)
        : undefined,
    ].filter((detail) => detail),
  );

  /** The Board's id if a Card can go there, or else NONE. Before the names are known, there is only the Pile. */
  function usableBoard(id: string | undefined): string {
    if (boards === undefined || id === MY_PILE_ID) return MY_PILE_ID;
    return boards.find((board) => board.id === id && !board.locked)?.id ?? NONE;
  }

  /** The List's id if it is on the Board, or else NONE. */
  function usableList(id: string | undefined): string {
    return board?.lists.find((list) => list.id === id)?.id ?? NONE;
  }

  async function change(): Promise<void> {
    isChanging = true;
    await tick();
    boardSelect?.focus();
  }

  async function start(): Promise<void> {
    const page = tab && (await readTab(tab));
    if (page === undefined) {
      cannotSave = true;
      return;
    }
    read = page;
    fields = fieldsOf(page.page);
    const { targetUrl } = page.page;
    findingPlaced = askSortpile({ kind: "placed", targetUrl }).then(
      (answer) => (placed = answer?.cards ?? []),
    );
    if ((await keepBoardsCopy()) !== undefined) stored = await readStored();
  }

  function step(by: number): void {
    const at = (imageAt + by + images.length) % images.length;
    fields = { ...fields!, imageUrl: images[at] };
  }

  /** Saves the page where the panel says, or with `updateOnly` where its Card is. */
  async function save(updateOnly = false): Promise<void> {
    if (isSaving || read === undefined || fields === undefined) return;
    // "Update only" isn't held back by what the destination lacks, but by a wrong Price it is.
    if (priceInput?.reportValidity() === false) return;
    // The panel stays until the background script has started.
    isSaving = true;
    await Promise.race([
      findingPlaced,
      new Promise((resolve) => setTimeout(resolve, PLACED_WAIT_MS)),
    ]);
    // sortpile's names may have come meanwhile, without the destination the user saw.
    await tick();
    if (!updateOnly && form?.reportValidity() === false) {
      isSaving = false;
      return;
    }
    const move = canMove && !updateOnly;
    const destination = updateOnly
      ? { listId: card!.listId }
      : pickedDestination();
    const page = {
      ...editedPage(
        read.page,
        // Copied out of Svelte's proxy, which can't be sent.
        { ...$state.snapshot(fields), ...(!takesNote && { note: "" }) },
        destination,
      ),
      // Only a pick is sent: sortpile knows the default as it is by then.
      ...(pile.id === pickedPile && { pile: pile.id }),
    };
    await Promise.all([
      tellBackground({ kind: "save-page", page, move }),
      // Before the names are known there was nothing to pick, and a Card that stays says nothing of the next page.
      boards !== undefined &&
        (card === undefined || move) &&
        rememberPick(board?.id ?? MY_PILE_ID, destination),
    ]);
    window.close();
  }

  function pickedDestination(): PageDestination | undefined {
    if (board === undefined) return undefined;
    return listId === NEW_LIST
      ? { boardId: board.id, newListTitle: newListTitle.trim() }
      : { listId };
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void save();
  }

  function submitOnEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    form?.requestSubmit();
  }

  /** The user goes on where something is missing, or else saves with Enter. */
  const focusNext = async (form: HTMLFormElement) => {
    // Until then the selects don't hold their values.
    await tick();
    form
      .querySelector<HTMLElement>("select:invalid, button[type='submit']")
      ?.focus();
  };

  $effect(() => {
    if (form === undefined) return;
    if (asksBoard) keepsBoard = true;
    if (board !== undefined && asksList) keepsList = true;
  });

  // sortpile's names, once it is opened while the panel is in a window of its own.
  chrome.storage.onChanged.addListener(
    () => void readStored().then((now) => (stored = now)),
  );
  void start();
</script>

<svelte:window
  onkeydown={(event) => {
    // The browser closes a popup by itself, but not a window.
    if (event.key === "Escape") window.close();
  }}
/>

<main>
  <WaitingPages bind:hasWaiting />
  {#if cannotSave}
    <p>This page can't be saved: its address isn't a web page's.</p>
  {:else if read === undefined || fields === undefined}
    <p class="muted">Reading the page…</p>
  {:else}
    <form
      bind:this={form}
      onsubmit={submit}
      {@attach (form) => void focusNext(form)}
    >
      <div class="card">
        <div class="picture">
          {#if fields.imageUrl === undefined}
            <div class="image muted">No image</div>
          {:else}
            <img
              class="image"
              src={fields.imageUrl}
              alt=""
              referrerpolicy="no-referrer"
            />
          {/if}
          {#if images.length > 1}
            <div class="steps">
              <button
                type="button"
                class="plain"
                aria-label="Previous image"
                onclick={() => step(-1)}
              >
                ‹
              </button>
              <span class="muted" aria-live="polite">
                {fields.imageUrl === undefined
                  ? "None"
                  : `${imageAt + 1} / ${images.length - 1}`}
              </span>
              <button
                type="button"
                class="plain"
                aria-label="Next image"
                onclick={() => step(1)}
              >
                ›
              </button>
            </div>
          {/if}
        </div>
        <div class="text">
          <textarea
            class="title"
            aria-label="Title"
            rows="2"
            maxlength={MAX_TITLE_LENGTH}
            bind:value={fields.title}
            onkeydown={submitOnEnter}></textarea>
          {#if details.length > 0}
            <p class="muted details">{details.join(" · ")}</p>
          {/if}
        </div>
      </div>
      {#if hasLookup(read.page.targetUrl)}
        <p class="muted">
          sortpile fills in this page's details itself. What you change here
          stays.
        </p>
      {/if}
      {#if shows("note") && takesNote}
        <label>
          Note
          <textarea
            rows="2"
            maxlength={MAX_PAGE_NOTE_LENGTH}
            bind:value={fields.note}></textarea>
        </label>
      {/if}
      {#if shows("type")}
        <label>
          Type
          <select bind:value={fields.type}>
            <!-- The address of a known service gives a Type of its own. -->
            {#if typeOfUrl(read.page.targetUrl) === undefined}
              <option value="">None</option>
            {/if}
            {#each itemTypes as type (type)}
              <option value={type}>{typeLabels[type]}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if shows("price")}
        <div class="row">
          <label>
            Price
            <input
              bind:this={priceInput}
              inputmode="decimal"
              bind:value={fields.amount}
              {@attach (input) => input.setCustomValidity(priceProblem)}
            />
          </label>
          <label>
            Currency
            <select bind:value={fields.currency}>
              {#each CURRENCIES as currency (currency)}
                <option>{currency}</option>
              {/each}
            </select>
          </label>
        </div>
      {/if}
      {#if shows("userTags")}
        <TagsField
          bind:tags={fields.userTags}
          suggestions={stored.boardsCopy?.userTags ?? []}
        />
      {/if}
      <!-- There from the start, so that a screen reader says what comes into it. -->
      <div class="already" aria-live="polite">
        {#if card !== undefined}
          <p>Already in <strong>{card.listTitle}</strong>.</p>
        {/if}
      </div>
      {#if !isChanging}
        <div class="destination muted">
          <span aria-live="polite">{destinationText}</span>
          {#if boards !== undefined}
            <button type="button" class="link" onclick={change}>Change</button>
          {/if}
        </div>
      {:else if card === undefined}
        <label>
          Pile
          <select bind:value={() => pile.id, (id) => (pickedPile = id)}>
            {#each pilesOf(stored.boardsCopy) as option (option.id)}
              <option value={option.id}>{option.name}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if asksBoard || (board !== undefined && asksList)}
        <div class="row">
          {#if asksBoard}
            <label>
              Board
              <select
                required
                bind:this={boardSelect}
                bind:value={
                  () => boardId,
                  (id) => {
                    pickedBoard = id;
                    pickedList = undefined;
                    keepsList = false;
                  }
                }
              >
                {#if boardId === NONE}
                  <option value={NONE}>Choose…</option>
                {/if}
                {#each boards ?? [] as option (option.id)}
                  <option value={option.id} disabled={option.locked}>
                    {option.name}{option.locked ? " (locked)" : ""}
                  </option>
                {/each}
                <option value={MY_PILE_ID}>{NO_BOARD}</option>
              </select>
            </label>
          {/if}
          {#if board !== undefined && asksList}
            <label>
              List
              <select
                required
                bind:value={() => listId, (id) => (pickedList = id)}
              >
                {#if listId === NONE}
                  <option value={NONE}>Choose…</option>
                {/if}
                {#each board.lists as list (list.id)}
                  <option value={list.id}>{list.title}</option>
                {/each}
                <option value={NEW_LIST}>New List…</option>
              </select>
            </label>
          {/if}
        </div>
      {/if}
      {#if board !== undefined && listId === NEW_LIST}
        <input
          aria-label="New List's title"
          placeholder="New List's title"
          required
          pattern=".*\S.*"
          maxlength={MAX_NAME_LENGTH}
          bind:value={newListTitle}
          {@attach (input) => input.focus()}
        />
      {/if}
      {#if boards === undefined}
        <p class="muted">
          Open sortpile once to see your Boards here.
          {#if !hasWaiting}
            <button
              type="button"
              onclick={() => openSortpile().then(() => window.close())}
            >
              Open sortpile
            </button>
          {/if}
        </p>
      {/if}
      <div class="row buttons">
        <button type="submit" class="main">
          {card === undefined ? "Save" : canMove ? "Move it here" : "Update"}
        </button>
        {#if card !== undefined && canMove}
          <button type="button" onclick={() => save(true)}>
            Update only
          </button>
        {/if}
        <button
          type="button"
          class="plain muted"
          onclick={() => chrome.runtime.openOptionsPage()}
        >
          Settings…
        </button>
      </div>
      <Connection pages="this page" />
    </form>
  {/if}
</main>

<style>
  main {
    box-sizing: border-box;
    width: var(--panel-width);
    max-width: 100%;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .card,
  .row {
    display: flex;
    gap: var(--space-3);
  }

  .picture {
    flex: none;
    width: var(--picture-width);
  }

  .image {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: var(--picture-height);
    border-radius: var(--radius);
    object-fit: contain;
    background: var(--color-surface-hover);
    font-size: var(--font-size-small);
  }

  .steps {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--font-size-small);
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .title {
    font-weight: var(--font-weight-bold);
  }

  .details {
    font-size: var(--font-size-small);
    overflow-wrap: anywhere;
  }

  .destination {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    font-size: var(--font-size-small);
    overflow-wrap: anywhere;
  }

  .link {
    flex: none;
    padding: 0;
    border: none;
    background: none;
    text-decoration: underline;
  }

  /* No gap of its own while it is empty. */
  .already:empty {
    margin-top: calc(-1 * var(--space-3));
  }

  .already p {
    padding: var(--space-2) var(--space-3);
    background: var(--color-surface-hover);
    overflow-wrap: anywhere;
  }

  label {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  label :is(select, input, textarea) {
    color: var(--color-text);
    font-size: var(--font-size);
  }

  .main {
    flex: 1;
    border-color: transparent;
    color: var(--color-surface);
    background: var(--color-text);
    font-weight: var(--font-weight-bold);
  }

  .main:hover:not(:disabled) {
    background: var(--color-text-muted);
  }
</style>
