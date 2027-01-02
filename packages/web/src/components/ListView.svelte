<script lang="ts">
  import {
    filterMatcher,
    formatListTotal,
    isCustomCardColor,
    listTotal,
    textMatcher,
    type Card,
    type CardColor,
    type Id,
    type Item,
    type List,
    type Operation,
  } from "@sortpile/core";
  import { tick } from "svelte";
  import type { Action } from "svelte/action";
  import { colorStyle } from "../colorStyle.ts";
  import type { ListRoom } from "../columnLayout.ts";
  import { countRender } from "../devCounters.ts";
  import { getDrag } from "../drag/context.ts";
  import { reorderShortcut, type DeleteScope } from "../keyboard.ts";
  import type { PriceContext } from "../previews/price.ts";
  import { listMoves } from "../state/listMoves.ts";
  import { neighbourList, otherBoards } from "../state/listToBoard.ts";
  import { displayName } from "../names.ts";
  import {
    alreadyPlaced,
    alreadyPlacedText,
    moveHereOperation,
    pickedPlaced,
    stillAsked,
    type AlreadyPlaced,
  } from "../state/alreadyPlaced.ts";
  import {
    cardPilesOf,
    sameCardPiles,
    type CardPiles,
  } from "../state/pileMarks.ts";
  import { getStore } from "../state/store.svelte.ts";
  import AddBox from "./AddBox.svelte";
  import CardEditor from "./CardEditor.svelte";
  import CardView from "./CardView.svelte";
  import ColorDialog from "./ColorDialog.svelte";
  import DeleteListDialog from "./DeleteListDialog.svelte";
  import InlineEdit from "./InlineEdit.svelte";
  import Menu from "./Menu.svelte";
  import MoveListDialog from "./MoveListDialog.svelte";

  /**
   * One List of the Board: its header, its Cards that pass the search and the Board's filter, and its add box (§7.3, §7.4).
   * Its header drags it above or below another List, or between Columns (or Alt+arrows move it), and Cards drop anywhere on it
   * (§8.3, §8.5). A click on the header's empty space, or its toggle, collapses it to the header and opens
   * it again (§7.6); its Column gives it `room` for its Cards, or shrinks it to its header (§7.12).
   */
  let {
    list,
    repeated,
    room,
    observe,
  }: {
    list: List;
    /** The Items with several Cards on the Board, each with those Cards, for the mark of a repeated Item (§5.6.4). */
    repeated: ReadonlyMap<Id, readonly Card[]>;
    /** Its share of the Column's height, once the Column was measured. */
    room: ListRoom | undefined;
    /** Watches an element whose height the Column's layout depends on. */
    observe: Action<HTMLElement>;
  } = $props();

  const store = getStore();
  const drag = getDrag();
  const title = $derived(displayName(list.title));
  /** On a locked Board (§3.6) the List only shows, collapses and scrolls. */
  const locked = $derived(store.state.boards[list.boardId]?.locked === true);

  const sources = $derived(store.state.sources);
  const matches = $derived(textMatcher(store.search));
  /** The Board's filter (§10.3). */
  const filter = $derived(store.state.boards[list.boardId]?.filter ?? null);
  const passes = $derived(filterMatcher(filter, sources));

  /** Collapsed by the user (§7.6): its Cards aren't rendered at all. */
  const collapsed = $derived(store.isCollapsed(list.id));
  /** Shrunk to its header by its Column for lack of room (§7.12): shown as a collapsed one, but not stored. */
  const shrunk = $derived(!collapsed && room?.shrunk === true);
  const open = $derived(!collapsed && !shrunk);

  /** The header's toggle: collapses an open List; opens a collapsed or shrunk one, which its Column then keeps open. */
  function toggle(): void {
    if (open) store.setCollapsed(list.id, true);
    else store.showList(list.id);
  }

  /** A click on the header's empty space toggles; its title, buttons and menu act for themselves. */
  function onheaderclick(event: MouseEvent): void {
    if ((event.target as Element).closest("button, a, input, .menu") !== null)
      return;
    toggle();
  }

  /**
   * The colour picked in the open Card editor or List colour dialog, shown on the Card or List before it
   * is saved (§7.7). It never enters the State, so dropping it is all that Cancel does.
   */
  let cardPreview = $state.raw<{ id: Id; color: CardColor | null } | null>(
    null,
  );
  let listPreview = $state.raw<{ color: CardColor | null } | null>(null);

  /** A Card with the colour picked for it, `null` for none, in place of its own. */
  function withColor(card: Card, color: CardColor | null): Card {
    const shown: { -readonly [K in keyof Card]: Card[K] } = { ...card };
    if (color === null) delete shown.color;
    else shown.color = color;
    return shown;
  }

  /** The List colour as it shows, `null` for none, and its custom properties. */
  const color = $derived(
    listPreview === null ? (list.color ?? null) : listPreview.color,
  );
  const custom = $derived(isCustomCardColor(color));
  const style = $derived(colorStyle("list", color));
  /** What its Cards with no colour of their own take: in Simple view alone, they show the List's (§7.7). */
  const cardsColor = $derived(
    store.state.boards[list.boardId]?.simple ? (color ?? undefined) : undefined,
  );
  let choosingColor = $state(false);
  let choosingBoard = $state(false);
  let askingDelete = $state(false);
  const hasOtherBoard = $derived(otherBoards(store.state, list).length > 0);
  let menu: Menu | undefined = $state();

  interface Row {
    readonly card: Card;
    readonly item: Item;
    /** The Rank on list, from 1. */
    readonly rank: number;
    readonly piles: CardPiles;
    readonly alsoOnBoard: string | undefined;
  }
  /** The titles of the Lists with the other Cards of a Card's Item, each once, or undefined when it has none. */
  function otherLists(card: Card): string | undefined {
    const others = repeated.get(card.itemId)?.filter((c) => c.id !== card.id);
    if (others === undefined) return undefined;
    const titles = others.map((c) =>
      displayName(store.state.lists[c.listId]?.title ?? ""),
    );
    return [...new Set(titles)].join(", ");
  }

  /** The last `shown`, by Card id. Not reactive: only `shown` reads and replaces it. */
  let lastRows: ReadonlyMap<Id, Row> = new Map();

  /**
   * The Cards to show, each with its Rank on list, which counts the ones the search or the filter hides. A row that
   * didn't change stays the same object, so that a change to one Card doesn't make the others work out
   * their faces again (§14.1).
   */
  const shown = $derived.by(() => {
    // Applied here and read once, not in each `CardView`, so that the other Cards don't pay for it (§14.1).
    const preview = cardPreview;
    const pilesOf = cardPilesOf(store.state);
    const rows = list.cardIds.flatMap((id, index): Row[] => {
      const card = store.state.cards[id];
      const item = card && store.state.items[card.itemId];
      if (!card || !item || !passes(item) || !matches(card, item)) return [];
      const face = preview?.id === id ? withColor(card, preview.color) : card;
      const piles = pilesOf(item);
      const alsoOnBoard = otherLists(card);
      const rank = index + 1;
      const last = lastRows.get(id);
      return last?.card === face &&
        last.item === item &&
        last.rank === rank &&
        sameCardPiles(last.piles, piles) &&
        last.alsoOnBoard === alsoOnBoard
        ? [last]
        : [{ card: face, item, rank, piles, alsoOnBoard }];
    });
    lastRows = new Map(rows.map((row) => [row.card.id, row]));
    return rows;
  });

  // Apart, with `sources`, so that `prices` stays the same object while none of the three changes.
  const showPrices = $derived(store.showPrices);
  const country = $derived(store.storeCountry);
  /** What the Cards' Prices are worked out from, read once for all of them (§14.1). */
  const prices: PriceContext | undefined = $derived(
    showPrices ? { sources, country } : undefined,
  );

  /** The count the header shows (§7.6): "(10)", or "(3/10)" while the search or the filter hides Cards. */
  const count = $derived(
    shown.length === list.cardIds.length
      ? `(${shown.length})`
      : `(${shown.length}/${list.cardIds.length})`,
  );
  /** What hides some of the Cards, as the tooltip names it: "the search shows", "the filters show" or both. */
  const hiding = $derived.by(() => {
    if (shown.length === list.cardIds.length) return undefined;
    const hides = (test: (card: Card, item: Item) => boolean) =>
      list.cardIds.some((id) => {
        const card = store.state.cards[id];
        const item = card && store.state.items[card.itemId];
        return card && item && !test(card, item);
      });
    if (!hides((_, item) => passes(item))) return "the search shows";
    return hides(matches)
      ? "the search and the filters show"
      : "the filters show";
  });
  const countTitle = $derived(
    hiding === undefined
      ? undefined
      : `Total of the ${shown.length} of ${list.cardIds.length} Cards ${hiding}`,
  );
  /** The List total of the Cards shown, "" for none or while the Board hides prices (§7.6). */
  const shownTotal = $derived(
    store.showPrices
      ? listTotal(
          shown,
          { sources: store.state.sources },
          Date.now(),
          store.storeCountry,
        )
      : undefined,
  );
  const total = $derived(
    shownTotal === undefined ? "" : formatListTotal(shownTotal.totals),
  );
  const totalTitle = $derived(
    shownTotal === undefined || shownTotal.leftOut === 0
      ? undefined
      : `${shownTotal.leftOut} Checked ${shownTotal.leftOut === 1 ? "Card" : "Cards"} not counted`,
  );

  // Development only, for the test that a drag re-renders no List (§8.8): counts each new `shown`,
  // which is each time the List's {#each} gets new Cards to render.
  if (import.meta.env.DEV) {
    $effect.pre(() => {
      void shown;
      countRender("list");
    });
  }

  let cardList: HTMLUListElement | undefined = $state();
  /** What scrolls the Cards, up to the List's room. */
  let scroller: HTMLElement | undefined = $state();
  let editingId: Id | null = $state(null);
  // Looked up in the State, not in `shown`: an edit can make the search or the filter hide the Card.
  const editing = $derived.by(() => {
    const card = editingId === null ? undefined : store.state.cards[editingId];
    const item = card && store.state.items[card.itemId];
    return card && item ? { card, item } : undefined;
  });
  // Deleted in another tab, the Card takes its editor along: it doesn't open again should the Card come back.
  $effect(() => {
    if (editingId === null || editing !== undefined) return;
    editingId = null;
    cardPreview = null;
  });

  /**
   * Set after an add, or a pick, of what was Placed on the Board already (§7.4): the question under the add
   * box, until Keep it there, Move it here, Esc or the next add.
   */
  let question: AlreadyPlaced | null = $state(null);
  // An undo that takes the add back takes its question with it: Move it here would move a Card for
  // lines that are gone.
  $effect(() => {
    if (question !== null && !stillAsked(store.state, question))
      question = null;
  });
  const questionText = $derived(
    question === null ? "" : alreadyPlacedText(store.state, question),
  );

  async function add(text: string, edit: boolean): Promise<boolean> {
    const added = store.do({
      kind: "addItemsFromLines",
      text,
      listId: list.id,
    });
    if (added === undefined) return false;
    question = alreadyPlaced(added.state, list.id, added.createdIds) ?? null;
    // `createdIds` hold the add's Items, then its Cards: only an add of one line that made one Card has
    // a Card to edit (§7.4). A line already on the Board has no Card and gets the question instead.
    if (edit && question === null) {
      const cards = added.createdIds.filter((id) => added.state.cards[id]);
      const items = added.createdIds.filter((id) => added.state.items[id]);
      if (cards.length === 1 && items.length === 1)
        editingId = cards[0] ?? null;
    }
    await showEnd();
    return true;
  }

  /** Shows the Card just added. Its Column keeps the List open for it (§7.12). */
  async function showEnd(): Promise<void> {
    store.showList(list.id);
    await tick();
    scroller?.scrollTo({ top: scroller.scrollHeight });
  }

  /** Puts an Item the add box suggested at the List's end, or asks when it is Placed already (§7.4). */
  async function pick(itemId: Id, edit: boolean): Promise<void> {
    question = pickedPlaced(store.state, list.id, itemId) ?? null;
    if (question !== null) return;
    const placed = store.do({
      kind: "placeItem",
      itemId,
      listId: list.id,
      index: list.cardIds.length,
    });
    if (placed === undefined) return;
    if (edit) editingId = placed.createdIds[0] ?? null;
    await showEnd();
  }

  /** Moves the Cards that placed the lines to where the lines would have gone, as one operation. */
  function moveHere(): void {
    if (question === null) return;
    const op = moveHereOperation(store.state, question);
    question = null;
    if (op !== null) store.do(op);
  }

  function dismissOnEscape(event: KeyboardEvent): void {
    if (question !== null && event.key === "Escape") question = null;
  }

  const moves = $derived(listMoves(store.state.boards[list.boardId], list.id));

  /** The List menu's moves, in order, each shown only when it applies (§3.2). */
  const menuMoves = $derived([
    { label: "Move up", op: moves.up },
    { label: "Move down", op: moves.down },
    { label: "Move to own column", op: moves.ownColumn },
  ]);

  /** Moves the List as one operation, and its title keeps the focus, in view. */
  async function moveTo(op: Operation | undefined): Promise<void> {
    if (op === undefined) return;
    store.do(op);
    await tick();
    // Moving to another Column makes a new element for the List, so look it up again.
    const moved = document.querySelector<HTMLElement>(
      `section[data-list-id="${CSS.escape(list.id)}"]`,
    );
    moved?.querySelector<HTMLElement>("header .name")?.focus();
    moved?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /**
   * Takes the List off the Board with `act`, which says whether it did. The focus then goes to the next
   * List's title, or the previous one's, or to "+ Add list" when none is left.
   */
  async function leaveBoard(act: () => boolean): Promise<void> {
    const next = neighbourList(store.state.boards[list.boardId], list.id);
    if (!act()) return;
    await tick();
    const target =
      next === undefined
        ? ".add-list :is(button, input)"
        : `section[data-list-id="${CSS.escape(next)}"] header .name`;
    document.querySelector<HTMLElement>(target)?.focus();
  }

  /** Moves the List to another Board, while this one stays open (§3.2). */
  function moveToBoard(boardId: Id): void {
    void leaveBoard(() => store.moveListToBoard(list.id, boardId));
  }

  /** Deletes the List with its Cards, and their Items too unless `keepItems` (§3.2). */
  function deleteList(keepItems: boolean): void {
    void leaveBoard(
      () =>
        store.do({ kind: "deleteList", listId: list.id, keepItems }) !==
        undefined,
    );
  }

  /**
   * Alt+←/→ in the header moves the List a place left or right, a stacked one out into a Column of its
   * own; Alt+↑/↓ moves it within its Column (§7.5). Its title keeps the focus.
   */
  function onheaderkeydown(event: KeyboardEvent): void {
    const side = reorderShortcut(event, "horizontal");
    const vertical = reorderShortcut(event, "vertical");
    if (side === null && vertical === null) return;
    // Not from the open List menu's entries: the menu would stay open over a List that moved away.
    if ((event.target as Element).closest(".menu .panel") !== null) return;
    // On a locked Board too, where Alt+←/→ would otherwise leave the page, as the browser's own.
    event.preventDefault();
    if (locked) return;
    if (side !== null) void moveTo(side < 0 ? moves.left : moves.right);
    else void moveTo(vertical! < 0 ? moves.up : moves.down);
  }

  /**
   * Deletes a Card, or its Item everywhere. When the Card had the focus, the next one (or the previous)
   * takes it.
   */
  async function remove(
    { id: cardId, itemId }: Card,
    scope: DeleteScope,
  ): Promise<void> {
    if (locked) return;
    const index = shown.findIndex(({ card }) => card.id === cardId);
    const nextId = (shown[index + 1] ?? shown[index - 1])?.card.id;
    const focused = document.activeElement?.closest("[data-card-id]");
    const hadFocus = focused?.getAttribute("data-card-id") === cardId;
    const done = store.do(
      scope === "item"
        ? { kind: "deleteItem", itemId }
        : { kind: "deleteCard", cardId },
    );
    // Refused, for the Item's Card on a locked Board (§3.6): the Card stays, and keeps the focus.
    if (done === undefined) return;
    if (!hadFocus || nextId === undefined) return;
    await tick();
    cardList
      ?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(nextId)}"]`)
      ?.focus();
  }
</script>

<svelte:window onkeydown={dismissOnEscape} />

<section
  class="list"
  data-list-id={list.id}
  class:open
  class:shrunk
  class:colored={color !== null}
  class:custom
  {style}
  aria-label={title}
  use:drag.draggable={{
    source: { kind: "list", listId: list.id },
    handle: "header",
    ghost: "header",
  }}
  use:drag.dropzone={{
    target: { kind: "list", listId: list.id },
    accepts: ["card", "item"],
    axis: "vertical",
    // A collapsed or shrunk List shows no Cards: one dropped on its header goes to its end (§8.3).
    ...(open ? { entries: ".cards" } : {}),
  }}
>
  <!-- Keys come from the header's buttons (the toggle among them); Alt+arrows move the List. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <!-- The colour is on the header too, which the drag ghost copies without the List. -->
  <header
    class:colored={color !== null}
    class:custom
    {style}
    onkeydown={onheaderkeydown}
    onclick={onheaderclick}
    use:observe
  >
    <button
      class="plain toggle"
      aria-expanded={open}
      aria-label={open ? "Collapse list" : "Expand list"}
      title={open ? "Collapse list" : "Expand list"}
      onclick={toggle}
    >
      <span aria-hidden="true">{open ? "▾" : "▸"}</span>
    </button>
    <div class="heading">
      <h2>
        <InlineEdit
          value={list.title}
          label="List title"
          keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
          {locked}
          onsave={(title) =>
            store.do({ kind: "renameList", listId: list.id, title })}
        />
      </h2>
      <span class="count" title={countTitle}>{count}</span>
    </div>
    <div class="end">
      {#if total !== ""}
        <span class="total" title={totalTitle}>{total}</span>
      {/if}
      {#if !locked}
        <Menu bind:this={menu} label="List menu: {title}" align="end">
          {#snippet trigger()}⋯{/snippet}
          {#snippet children(close)}
            {#each menuMoves as entry (entry.label)}
              {#if entry.op !== undefined}
                {@const op = entry.op}
                <button
                  class="plain"
                  onclick={() => {
                    close();
                    void moveTo(op);
                  }}
                >
                  {entry.label}
                </button>
              {/if}
            {/each}
            {#if hasOtherBoard}
              <button
                class="plain"
                onclick={() => {
                  close();
                  // For the dialog to give the focus back to, once the entry is gone.
                  menu?.focus();
                  choosingBoard = true;
                }}
              >
                Move to another board…
              </button>
            {/if}
            <button
              class="plain"
              onclick={() => {
                close();
                // For the dialog to give the focus back to, once the entry is gone.
                menu?.focus();
                choosingColor = true;
              }}
            >
              Colour…
            </button>
            <button
              class="plain danger"
              onclick={() => {
                close();
                // For the dialog to give the focus back to, once the entry is gone.
                menu?.focus();
                if (list.cardIds.length === 0) deleteList(true);
                else askingDelete = true;
              }}
            >
              Delete list…
            </button>
          {/snippet}
        </Menu>
      {/if}
    </div>
  </header>
  <!-- A collapsed List renders no Cards. A shrunk one keeps them, hidden, so its Column can measure them. -->
  {#if !collapsed}
    <div class="body">
      <div
        class="scroller"
        bind:this={scroller}
        style:max-height={room === undefined ? undefined : `${room.cards}px`}
        use:drag.autoscroll={{ axis: "vertical" }}
      >
        <ul class="cards" bind:this={cardList} use:observe>
          {#each shown as { card, item, rank, piles, alsoOnBoard } (card.id)}
            <CardView
              {card}
              {item}
              {rank}
              {piles}
              {alsoOnBoard}
              {prices}
              {locked}
              listColor={cardsColor}
              onedit={() => {
                if (!locked) editingId = card.id;
              }}
              ondelete={(scope) => remove(card, scope)}
            />
          {/each}
        </ul>
      </div>
      <div class="foot" use:observe>
        {#if !locked}
          <AddBox
            label="Add card to {title}"
            onadd={add}
            board={store.state.boards[list.boardId]}
            onpick={pick}
          />
          {#if question !== null}
            <!-- Inline under the box, not a dialog (§7.4): the other lines have their Cards already. -->
            <div class="question" data-no-drag>
              <p role="status">{questionText}</p>
              <button onclick={() => (question = null)}>Keep it there</button>
              <button onclick={moveHere}>Move it here</button>
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}
  {#if editing !== undefined}
    <CardEditor
      card={editing.card}
      item={editing.item}
      onpreview={(color) => (cardPreview = { id: editing.card.id, color })}
      onclose={() => {
        cardPreview = null;
        editingId = null;
      }}
    />
  {/if}
  {#if choosingBoard}
    <MoveListDialog
      {list}
      onpick={moveToBoard}
      onclose={() => (choosingBoard = false)}
    />
  {/if}
  {#if askingDelete}
    <DeleteListDialog
      {list}
      hidden={list.cardIds.length - shown.length}
      onpick={deleteList}
      onclose={() => (askingDelete = false)}
    />
  {/if}
  {#if choosingColor}
    <ColorDialog
      heading="List colour"
      saved={list.color ?? null}
      operation={(color) => ({ kind: "setListColor", listId: list.id, color })}
      onpreview={(color) => (listPreview = { color })}
      onclose={() => {
        listPreview = null;
        choosingColor = false;
      }}
    />
  {/if}
</section>

<style>
  .list {
    display: flex;
    flex: none;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    max-height: 100%;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
  }

  /* The cue that the List can be dragged, by its header, the handle: a hovered Card doesn't light it. */
  .list:has(> header:hover) {
    box-shadow: var(--draggable-hover-shadow);
  }

  /* The List colour (§7.7): it fills the List behind its Cards, which keep their own, or in Simple view
     take this one (`cardsColor`). The ghost of a dragged List is a copy of its header alone, so the header brings the colour there. */
  .list.colored,
  :global(.drag-ghost > header.colored) {
    background: var(--list-bg);
  }

  /*
   * A custom colour: the header takes its black or white text, as a Card does (see `CardView`). Set on it
   * and not on the List, whose Cards, add box and dialogs keep the theme's tokens. A
   * hovered button keeps the List's colour, so a border in its text's colour is its cue.
   */
  .custom > header,
  :global(.drag-ghost > header.custom) {
    --color-text: var(--list-fg);
    --color-text-muted: var(--list-fg);
    --color-accent: var(--list-fg);
    --color-danger: var(--list-fg);
    --color-surface: var(--list-bg);
    --color-surface-hover: var(--list-bg);
    color: var(--list-fg);
  }

  /* The question under the add box (§7.4) is on the List's colour; its buttons are on the plain surface. */
  .custom .question p {
    color: var(--list-fg);
  }

  .custom > header :global(button:hover) {
    border-color: var(--hover-control-border);
  }

  .custom > header :global(:focus-visible),
  .custom > .body > .foot :global(:focus-visible) {
    outline-color: var(--list-fg);
  }

  /* The theme's tint can vanish into a custom colour, so it goes towards the text's black or white. */
  .list.custom:has(> header:hover) {
    box-shadow: inset 0 0 0 100vmax
      color-mix(in srgb, var(--list-fg) var(--card-hover-tint-mix), transparent);
  }

  header {
    display: flex;
    cursor: var(--draggable-cursor, grab);
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }

  /* Simple view (§7.3): a line under the title, in its colour. A List that shows its header alone keeps the
     line's room, so that its Column measures the same header either way (§7.12). As padding: forced colours
     would show a transparent border. */
  :global(.simple) .list > header {
    padding-bottom: 1px;
  }

  :global(.simple) .list.open > header {
    padding-bottom: 0;
    border-bottom: 1px solid currentColor;
  }

  /* The title and its count, together in the DOM; laid out as the header's own items. */
  .heading {
    display: contents;
  }

  /*
   * §7.6: only the title gives way, cut with an ellipsis; the count stays right after it and the total is
   * never cut. The title grows up to its own width, so the count follows its visible end. Its basis is all
   * it reserves on a line, so the header wraps (the total and the menu first, never the count) only when the
   * count and the total don't fit beside that much of the title.
   */
  h2 {
    flex: 1 1 6ch;
    min-width: 0;
    max-width: max-content;
  }

  .count {
    flex: none;
  }

  /* The total and the List menu, at the header's right edge whether or not there is a total. */
  .end {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    margin-left: auto;
  }

  /* The List menu's entries, one to a line. */
  .end :global(.panel > button) {
    display: block;
    width: 100%;
  }

  .toggle {
    flex: none;
    padding: 0 var(--space-1);
  }

  /*
   * Below the header: the Cards, up to the room the Column gives them, then the add box. Before the
   * Column is measured, the List is no taller than the Column, as a List alone in one always was.
   */
  .body {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  /* Shrunk for lack of room: its header alone, as a collapsed List, with nothing below it to reach. */
  .shrunk .body {
    height: 0;
    overflow: hidden;
    visibility: hidden;
  }

  .scroller {
    min-height: 0;
    overflow-y: auto;
  }

  /* A flow root, so that its height includes its children's margins, which the Column measures. */
  .foot {
    display: flow-root;
    flex: none;
  }

  .question {
    margin-top: var(--space-2);
  }

  .question p {
    margin: 0 0 var(--space-2);
  }

  .cards {
    margin: 0;
    padding: var(--space-1);
    list-style: none;
  }
</style>
