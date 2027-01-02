<script lang="ts">
  import {
    filterMatcher,
    knownFilterFields,
    MY_PILE_ID,
    sortItems,
    textMatcher,
    type Board,
    type CardColor,
    type Filter,
    type Id,
    type OwnPile,
    type Source,
    type Sort,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import { getInspector } from "../debug.ts";
  import { getDrag } from "../drag/context.ts";
  import { pileCount } from "../names.ts";
  import { newParts, type RefreshChoice } from "../sources/adapter.ts";
  import { adapterFor, needsUpload } from "../sources/adapters.ts";
  import { isLetterboxdSource } from "../sources/letterboxd/refresh.ts";
  import { defaultRole, NO_CARD, type Pile } from "../state/piles.ts";
  import type { PileLoading } from "../state/loading.ts";
  import { oldRefresh } from "../state/sources.ts";
  import { getStore, type ExportUpload } from "../state/store.svelte.ts";
  import AddBox from "./AddBox.svelte";
  import AddToList from "./AddToList.svelte";
  import ColorDialog from "./ColorDialog.svelte";
  import FilterButton from "./FilterButton.svelte";
  import FilterChips from "./FilterChips.svelte";
  import Menu from "./Menu.svelte";
  import PileHeader from "./PileHeader.svelte";
  import PileItem from "./PileItem.svelte";
  import SearchBox from "./SearchBox.svelte";
  import TextField from "./TextField.svelte";

  /**
   * One Pile of the panel: its header row (name, Item count, unplaced count) in its Pile colour (§7.7),
   * and, when it is the open one, a menu and its Items, without the placed ones unless `showPlaced`. An
   * Own pile has an add box on top, and its Items get no Card (§4.9, §7.4); one the user made also has rename,
   * settings and delete in its menu. A Source's Pile also has the time
   * of its last refresh or the error of its last fetch (§4.7), and in its menu, besides the colour and
   * hiding it on the open Board, rename, refresh, settings and delete (§7.2). A Source read from a file
   * refreshes from a newer file (§4.4), and the Letterboxd diary from its RSS feed or from an export.
   * After an upload of an export of several Sources, a note says how many Piles it refreshed, emptied and left
   * as they were and, when it holds files that aren't Sources yet, offers them through `onexport`, which opens
   * no dialog by itself. When it is `movable`, the Pile drags by its header row (§8.5). On a phone its Items don't scroll by themselves: the panel
   * scrolls all the Piles.
   */
  let {
    pile,
    board,
    placed,
    showPlaced,
    open,
    movable,
    loading,
    onopen,
    onclose,
    onheaderkeydown,
    onhide,
    onsettings,
    onpilesettings,
    ondeletesource,
    ondeletepile,
    onboarddefault,
    onexport,
    onchooserefresh,
  }: {
    pile: Pile;
    /** The open Board. */
    board: Board | undefined;
    placed: ReadonlySet<Id>;
    showPlaced: boolean;
    open: boolean;
    /** Whether there is another Pile to move it above or below. */
    movable: boolean;
    loading: PileLoading | undefined;
    onopen: () => void;
    onclose: () => void;
    /** A key pressed on the Pile's name. */
    onheaderkeydown: (event: KeyboardEvent) => void;
    /** Hides the Pile on the open Board. None when there is no Board, or no other Pile. */
    onhide: (() => void) | undefined;
    onsettings: (source: Source) => void;
    /** Opens the settings of this Own pile, which the user made. */
    onpilesettings: (pile: OwnPile) => void;
    ondeletesource: (source: Source) => void;
    /** Deletes this Own pile, which the user made. */
    ondeletepile: () => void;
    /** Makes a Pile the open Board's own Default Pile, or with `null` clears that (§4.9). */
    onboarddefault: (pileId: Id | null) => void;
    onexport: (upload: ExportUpload) => void;
    /** Asks which Piles an uploaded export that doesn't say whose it is refreshes (§4.8). */
    onchooserefresh: (
      choices: readonly RefreshChoice[],
    ) => Promise<ReadonlySet<Id>>;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const inspector = getInspector();
  const unplacedItems = $derived(
    pile.items.filter((item) => !placed.has(item.id)),
  );
  const rows = $derived(showPlaced ? pile.items : unplacedItems);

  /** The quick find of the open Pile (§10.3): never stored, and cleared when another Pile opens. */
  let query = $state("");
  $effect(() => {
    if (!open) {
      query = "";
      renaming = false;
    }
  });
  const sort: Sort = $derived(store.state.settings.pileSorts[pile.id] ?? null);
  const sortChoices: readonly { label: string; sort: Sort }[] = [
    { label: "Pile order", sort: null },
    { label: "Title A–Z", sort: { field: "title", direction: "asc" } },
    { label: "Title Z–A", sort: { field: "title", direction: "desc" } },
  ];
  const sortKey = (value: Sort): string =>
    value === null ? "" : `${value.field}-${value.direction}`;
  const searching = $derived(query.trim() !== "");
  const sources = $derived(store.state.sources);
  /** The Pile's saved filter (§10.3). */
  const filter: Filter = $derived(
    store.state.settings.pileFilters[pile.id] ?? null,
  );
  /** From all the Pile's Items, so that "Show placed" doesn't change what the dropdown offers. */
  const knownFields = $derived(knownFilterFields(pile.items, sources));
  const setFilter = (changed: Filter) => store.setPileFilter(pile.id, changed);
  let filterButton: FilterButton | undefined = $state();
  const shown = $derived.by(() => {
    let items = sortItems(rows, sort);
    if (filter !== null) items = items.filter(filterMatcher(filter, sources));
    if (!searching) return items;
    const matches = textMatcher(query);
    return items.filter((item) => matches(NO_CARD, item));
  });

  const source = $derived(pile.source);
  /** How a file refreshes this Source, when one can (§4.4). */
  const reader = $derived(
    source === undefined ? undefined : adapterFor(source.kind)?.file,
  );
  const refreshing = $derived(
    source !== undefined && store.refreshing.has(source.id),
  );
  let renaming = $state(false);

  const savedColor = $derived(store.state.settings.pileColors[pile.id] ?? null);
  let choosingColor = $state(false);
  /** The colour picked in the open dialog, shown before it is saved, as a List's is (§7.7). */
  let colorPreview = $state.raw<{ color: CardColor | null } | null>(null);
  /** The Pile colour as it shows, `null` for none. */
  const color = $derived(
    colorPreview === null ? savedColor : colorPreview.color,
  );
  let upload: HTMLInputElement | undefined = $state();

  /**
   * The last upload's feedback: a moment's note, kept here and not in stored data. It shows until the
   * Pile is refreshed again (this Source starts refreshing, by any route, or another Pile's upload
   * changes its time of last refresh or its error), the refresh is undone, or the app is reloaded. An
   * upload that left this Pile as it was is told undone by a Pile it did refresh, hence `stamp`.
   */
  let uploadNote: (ExportUpload & { stamp: string }) | undefined = $state.raw();
  /** The times of last refresh and the errors of this Pile and of the one the upload refreshed. */
  const stampOf = ({ refreshedId }: ExportUpload): string =>
    JSON.stringify(
      [pile.id, refreshedId].map((id) => {
        const { lastRefreshedAt, lastError } = store.state.sources[id] ?? {};
        return [lastRefreshedAt, lastError];
      }),
    );
  // Cleared, not just hidden, so a refresh that ends on the same error doesn't bring it back.
  $effect(() => {
    if (refreshing) uploadNote = undefined;
  });
  const note = $derived(
    uploadNote !== undefined && stampOf(uploadNote) === uploadNote.stamp
      ? uploadNote
      : undefined,
  );
  /** How many files of the noted export aren't Sources yet: live, so it drops once they're added. */
  const notAdded = $derived(
    note === undefined ? 0 : newParts(note.file, store.state).length,
  );

  /** The note's words: what the export did to how many Piles, and how many of its files aren't Sources yet. */
  function noteMessage(
    { pilesRefreshed, pilesEmptied, pilesLeft, file }: ExportUpload,
    notAddedCount: number,
  ): string {
    const did = [
      ...(pilesRefreshed > 0 || pilesEmptied === 0
        ? [`refreshed ${pileCount(pilesRefreshed)}`]
        : []),
      ...(pilesEmptied > 0
        ? [
            `emptied ${pilesRefreshed > 0 ? pilesEmptied : pileCount(pilesEmptied)}`,
          ]
        : []),
      ...(pilesLeft > 0
        ? [`left ${pilesLeft} as ${pilesLeft === 1 ? "it was" : "they were"}`]
        : []),
    ];
    const last = did.pop()!;
    const piles = `The export ${did.length === 0 ? last : `${did.join(", ")} and ${last}`}`;
    if (notAddedCount === 0) return piles;
    const parts =
      notAddedCount === 1
        ? `1 ${file.partName.one} in it isn't a Source yet`
        : `${notAddedCount} ${file.partName.many} in it aren't Sources yet`;
    return `${piles} · ${parts}`;
  }

  async function uploaded(
    target: Source,
    input: HTMLInputElement,
  ): Promise<void> {
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;
    uploadNote = undefined;
    const done = await store.refreshFromUpload(
      target.id,
      file,
      onchooserefresh,
    );
    if (done !== undefined && store.state.sources[target.id] !== undefined)
      uploadNote = { ...done, stamp: stampOf(done) };
  }
  let menu: Menu | undefined = $state();

  const timeFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  /** The Own pile's record, for one the user made, which they can rename, set up and delete; My pile has none (§4.9). */
  const made: OwnPile | undefined = $derived(store.state.piles[pile.id]);

  /** What this Pile is for what is added on a Board; none for a Source's, which takes nothing by hand (§4.9). */
  const role = $derived(
    source === undefined ? defaultRole(store.state, board, pile.id) : undefined,
  );

  function rename(name: string, close: () => void): void {
    renaming = false;
    close();
    menu?.focus();
    if (name === pile.name) return;
    store.do(
      source === undefined
        ? { kind: "renamePile", pileId: pile.id, name }
        : { kind: "renameSource", sourceId: source.id, name },
    );
  }

  let section: HTMLElement | undefined = $state();
  let itemList: HTMLUListElement | undefined = $state();

  async function add(text: string): Promise<boolean> {
    const added = store.do({
      kind: "addItemsFromLines",
      text,
      pileId: pile.id,
    });
    if (added === undefined) return false;
    await tick();
    itemList?.scrollTo({ top: itemList.scrollHeight });
    return true;
  }

  function focusHeader(): void {
    section?.querySelector<HTMLElement>(".header")?.focus();
  }

  /** Deletes an Item and its Cards. The next row (or the previous) takes the focus; with none, the Pile's header, not
   * the add box, where Ctrl+Z would be the field's own. */
  async function remove(itemId: Id): Promise<void> {
    const index = shown.findIndex((item) => item.id === itemId);
    const nextId = (shown[index + 1] ?? shown[index - 1])?.id;
    // Refused, for its Card on a locked Board (§3.6): the row stays.
    if (store.do({ kind: "deleteItem", itemId }) === undefined) return;
    await tick();
    if (nextId === undefined) focusHeader();
    else
      itemList
        ?.querySelector<HTMLElement>(
          `[data-drag-id="${CSS.escape(nextId)}"] button`,
        )
        ?.focus();
  }
</script>

<!-- A command of the menu that chooses a Default Pile (§4.9). -->
{#snippet defaultCommand(label: string, close: () => void, choose: () => void)}
  <button
    class="plain command"
    onclick={() => {
      close();
      // The command itself is gone from the menu by then.
      menu?.focus();
      choose();
    }}
  >
    {label}
  </button>
{/snippet}

<!-- `after`: the note follows the time of last refresh on its line, after a separator. -->
{#snippet noteText(shown: ExportUpload, after: boolean)}
  <span role="status">
    {after ? " · " : ""}{noteMessage(shown, notAdded)}
  </span>
  {#if notAdded > 0}
    <button class="plain link" onclick={() => onexport(shown)}> Add… </button>
  {/if}
{/snippet}

<section
  bind:this={section}
  class="pile"
  class:open
  data-pile-id={pile.id}
  aria-label={pile.name}
  use:drag.draggable={{
    source: { kind: "pile", pileId: pile.id },
    handle: ".header-row",
    ghost: ".header-row",
    disabled: !movable,
  }}
>
  <PileHeader
    id={pile.id}
    name={pile.name}
    logo={pile.id === MY_PILE_ID}
    mark={role?.mark}
    {color}
    expanded={open}
    count={pile.items.length}
    detail={open
      ? `${pile.items.length} ${pile.items.length === 1 ? "item" : "items"} · ${unplacedItems.length} unplaced`
      : undefined}
    {movable}
    sticky={open ? "phone" : undefined}
    onclick={open ? onclose : onopen}
    onkeydown={onheaderkeydown}
  >
    {#if open}
      {#if source !== undefined && reader !== undefined}
        <input
          bind:this={upload}
          type="file"
          accept={reader.accept}
          hidden
          aria-label="{reader.label} for {pile.name}"
          onchange={(event) => uploaded(source, event.currentTarget)}
        />
      {/if}
      <Menu bind:this={menu} label="Pile menu: {pile.name}" align="end">
        {#snippet trigger()}⋯{/snippet}
        {#snippet children(close)}
          {#if renaming}
            <TextField
              value={pile.name}
              label={source === undefined ? "Pile name" : "Source name"}
              submitOnBlur
              onsubmit={(name) => rename(name, close)}
              oncancel={() => (renaming = false)}
            />
          {:else}
            {#if source !== undefined || made !== undefined}
              <button class="plain command" onclick={() => (renaming = true)}>
                Rename
              </button>
            {/if}
            {#if source !== undefined}
              <!-- §4.4: a file Source refreshes only from a newer file, and the diary from its RSS feed too. -->
              {#if !needsUpload(source)}
                <button
                  class="plain command"
                  disabled={refreshing}
                  onclick={() => {
                    close();
                    menu?.focus();
                    void store.refreshSource(source.id);
                  }}
                >
                  {isLetterboxdSource(source)
                    ? "Add new films from the RSS feed"
                    : "Refresh"}
                </button>
              {/if}
              {#if reader !== undefined}
                <button
                  class="plain command"
                  disabled={refreshing}
                  onclick={() => {
                    close();
                    menu?.focus();
                    upload?.click();
                  }}
                >
                  {reader.refreshLabel}
                </button>
              {/if}
              <button
                class="plain command"
                onclick={() => {
                  close();
                  onsettings(source);
                }}
              >
                Settings…
              </button>
              {#if inspector?.linkOf(source) !== undefined}
                <button
                  class="plain command"
                  onclick={() => {
                    close();
                    inspector.inspectSource(source);
                  }}
                >
                  Inspect Source
                </button>
              {/if}
            {:else if made !== undefined}
              <button
                class="plain command"
                onclick={() => {
                  close();
                  // For the dialog to give the focus back to, once the entry is gone.
                  menu?.focus();
                  onpilesettings(made);
                }}
              >
                Settings…
              </button>
            {/if}
            <button
              class="plain command"
              onclick={() => {
                close();
                // For the dialog to give the focus back to, once the entry is gone.
                menu?.focus();
                choosingColor = true;
              }}
            >
              Colour…
            </button>
            {#if role?.canBeMain}
              {@render defaultCommand("Make default", close, () =>
                store.do({ kind: "setDefaultPile", pileId: pile.id }),
              )}
            {/if}
            {#if role?.canBeBoards}
              {@render defaultCommand("Use for this board", close, () =>
                onboarddefault(pile.id),
              )}
            {:else if role?.isBoards}
              {@render defaultCommand("Stop using for this board", close, () =>
                onboarddefault(null),
              )}
            {/if}
            {#if onhide !== undefined}
              <button
                class="plain command"
                onclick={() => {
                  close();
                  onhide();
                }}
              >
                Hide on this board
              </button>
            {/if}
            {#if source !== undefined}
              <button
                class="plain command danger"
                onclick={() => {
                  close();
                  ondeletesource(source);
                }}
              >
                Delete source…
              </button>
            {:else if made !== undefined}
              <button
                class="plain command danger"
                onclick={() => {
                  close();
                  // For the question to give the focus back to, when it is cancelled.
                  menu?.focus();
                  ondeletepile();
                }}
              >
                Delete pile…
              </button>
            {/if}
          {/if}
        {/snippet}
      </Menu>
    {/if}
  </PileHeader>
  {#if open}
    <!-- Always this tall, so the rows below don't jump when the bar comes and goes. -->
    <div class="loading">
      {#if loading !== undefined}
        <progress
          aria-label="Loading {pile.name}"
          max={loading.total}
          value={loading.loaded}
        ></progress>
        <span class="counts">Loading {loading.loaded} of {loading.total}</span>
      {/if}
    </div>
  {/if}
  {#if open && source !== undefined}
    {#if refreshing}
      <p class="status">Refreshing…</p>
    {:else if source.lastError !== undefined}
      <p class="status error" role="alert">⚠ {source.lastError}</p>
      {#if note !== undefined}
        <p class="status">{@render noteText(note, false)}</p>
      {/if}
    {:else if source.lastRefreshedAt !== null}
      <!-- Judged when the line is drawn: opening the Pile again judges it again. -->
      {@const old = oldRefresh(source.lastRefreshedAt, Date.now())}
      <p class="status">
        <span
          class:old={old?.level === "old"}
          class:very-old={old?.level === "very-old"}
          title={old === undefined ? undefined : `Refreshed ${old.text}`}
        >
          Refreshed {timeFormat.format(source.lastRefreshedAt)}
        </span>{#if note !== undefined}{@render noteText(note, true)}{/if}
      </p>
    {/if}
  {/if}
  {#if open}
    <div class="tools">
      <div class="find">
        <SearchBox
          bind:value={query}
          label="Search {pile.name}"
          placeholder="Search this pile…"
        />
      </div>
      <FilterButton
        bind:this={filterButton}
        of={pile.name}
        {filter}
        known={knownFields}
        onchange={setFilter}
        ongone={focusHeader}
      />
      {#if searching && filter === null}
        <span class="counts" role="status">{shown.length} found</span>
      {/if}
      <select
        aria-label="Sort {pile.name}"
        value={sortKey(sort)}
        onchange={(event) =>
          store.setPileSort(
            pile.id,
            sortChoices.find(
              (c) => sortKey(c.sort) === event.currentTarget.value,
            )?.sort ?? null,
          )}
      >
        {#each sortChoices as choice (choice.label)}
          <option value={sortKey(choice.sort)}>{choice.label}</option>
        {/each}
      </select>
      <AddToList {board} items={shown} {placed} onadded={focusHeader} />
    </div>
    {#if filter !== null}
      <div class="filters">
        <FilterChips
          {filter}
          onchange={setFilter}
          oncleared={() => filterButton?.focus()}
        />
        <span class="counts" role="status">
          {shown.length} of {rows.length} shown
        </span>
      </div>
    {/if}
    {#if source === undefined}
      <AddBox
        label="Add to {pile.name}"
        placeholder="Paste a link or write something…"
        onadd={add}
      />
    {/if}
    <ul class="items" data-rows bind:this={itemList}>
      {#each shown as item (item.id)}
        <PileItem
          {item}
          pileId={pile.id}
          placed={placed.has(item.id)}
          ondelete={() => remove(item.id)}
        />
      {/each}
    </ul>
  {/if}
  {#if choosingColor}
    <ColorDialog
      heading="Pile colour"
      saved={savedColor}
      operation={(color) => ({ kind: "setPileColor", pileId: pile.id, color })}
      onpreview={(color) => (colorPreview = { color })}
      onclose={() => {
        colorPreview = null;
        choosingColor = false;
      }}
    />
  {/if}
</section>

<style>
  .pile {
    border-bottom: 1px solid var(--color-border);
    display: flex;
    flex: none;
    flex-direction: column;
    min-height: 0;
  }

  .pile.open {
    flex: 0 1 auto;
  }

  .loading {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    box-sizing: border-box;
    height: 1rem;
    padding-inline: var(--space-2);
    font-size: var(--font-size-small);
  }

  .loading progress {
    flex: 1;
    min-width: 0;
    height: 0.5rem;
  }

  .status {
    margin: 0;
    padding-inline: var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .status .link {
    padding: 0;
    text-decoration: underline;
  }

  .status.error {
    color: var(--color-danger);
  }

  .status .old {
    color: var(--color-refresh-old);
  }

  .status .very-old {
    color: var(--color-refresh-very-old);
  }

  .command {
    display: block;
    width: 100%;
    text-align: start;
  }

  .counts {
    color: var(--color-text-muted);
    font-size: var(--font-size-small);
  }

  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding-inline: var(--space-1);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
  }

  .find {
    flex: 1;
    min-width: 8em;
  }

  .items {
    min-height: 0;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
    list-style: none;
  }

  /* On a phone (§7.2) the open Pile is as tall as all its Items; its header stays at the top. */
  :global([data-phone]) .pile.open {
    flex: none;
  }

  :global([data-phone]) .items {
    overflow-y: visible;
  }

  /* A row that takes the focus scrolls clear of the header, which would cover it. */
  :global([data-phone]) .items :global(.item) {
    scroll-margin-top: 3em;
  }
</style>
