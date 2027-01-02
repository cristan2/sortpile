<script lang="ts">
  import BoardView from "./components/BoardView.svelte";
  import CardMoves from "./components/CardMoves.svelte";
  import HelpDialog from "./components/HelpDialog.svelte";
  import NoBoards from "./components/NoBoards.svelte";
  import PilesPanel from "./components/PilesPanel.svelte";
  import { setInspector } from "./debug.ts";
  import { setDrag } from "./drag/context.ts";
  import { DragController } from "./drag/controller.ts";
  import SyncDialog from "./components/SyncDialog.svelte";
  import TopBar from "./components/TopBar.svelte";
  import {
    deleteScope,
    historyShortcut,
    isHelpShortcut,
    isSearchShortcut,
    type HistoryShortcut,
  } from "./keyboard.ts";
  import { phone } from "./phone.ts";
  import { undeletedText } from "./share/text.ts";
  import { setShareLinks, type ShareLinks } from "./share/shareLinks.ts";
  import { refocusRow, rowOf } from "./shownRows.ts";
  import { setStore, type AppStore } from "./state/store.svelte.ts";
  import type { Inspector } from "./inspector/inspector.svelte.ts";
  import { setSync, type Sync } from "./sync/sync.svelte.ts";
  import { onDestroy, tick } from "svelte";

  /** The whole app (§7.1). It provides the store to every component below it. */
  let {
    store,
    sync,
    shareLinks,
    inspector,
  }: {
    store: AppStore;
    sync: Sync;
    shareLinks: ShareLinks;
    inspector: Inspector | undefined;
  } = $props();
  // The store is made once in main.ts and never replaced.
  // svelte-ignore state_referenced_locally
  setStore(store);
  // Like the store, made once in main.ts.
  // svelte-ignore state_referenced_locally
  setSync(sync);
  // Like the store, made once in main.ts.
  // svelte-ignore state_referenced_locally
  setShareLinks(shareLinks);
  // Like the store, made once in main.ts.
  // svelte-ignore state_referenced_locally
  setInspector(inspector);

  /** The one drag controller (§8): a drop becomes an operation in the store, and a flick a move of §8.11. */
  const drag = new DragController(
    (drop) => store.drop(drop),
    (source) => store.canDrag(source),
    (row, side) => void cardMoves.flick(row, side),
  );
  setDrag(drag);
  onDestroy(() => drag.destroy());
  // Another tab's change, or a fetched preview, can move what a drag has measured.
  $effect(() => {
    void store.state;
    drag.remeasure();
  });

  const settings = $derived(store.state.settings);
  const board = $derived(
    settings.activeBoardId === null
      ? undefined
      : store.state.boards[settings.activeBoardId],
  );

  $effect(() => {
    document.documentElement.dataset["theme"] = settings.theme;
  });

  $effect(() => {
    document.documentElement.toggleAttribute("data-phone", phone.current);
  });

  // The links of a Board go with it, whatever takes it away (§13.5.6).
  $effect(() => {
    void shareLinks.follow(store.state.boards, store.replacements);
  });

  /** The next click elsewhere than the found Card ends its highlight (§7.2). */
  function onpointerdown(event: PointerEvent): void {
    const found = store.foundCardId;
    if (found === null) return;
    const card = (event.target as Element).closest("[data-card-id]");
    if (card?.getAttribute("data-card-id") !== found) store.clearFoundCard();
  }

  /**
   * Whether Ctrl or Cmd is held, as an attribute of <html>, so that every Card's control shows from CSS
   * alone what a click on it would do (§3.3). Pointer moves say it too, because a window without the
   * focus gets no key events. Setting it to what it already is costs no restyle.
   */
  function holdCtrl(held: boolean): void {
    document.documentElement.toggleAttribute("data-ctrl-held", held);
  }

  function trackCtrl(event: KeyboardEvent | PointerEvent): void {
    holdCtrl(deleteScope(event) === "item");
  }

  /** Without the focus, nothing would say that the key was released after the pointer left. */
  function onpointerleave(): void {
    if (!document.hasFocus()) holdCtrl(false);
  }

  let topBar: TopBar | undefined = $state();
  let helpDialog: HelpDialog;
  let cardMoves: CardMoves;

  function onkeydown(event: KeyboardEvent): void {
    // Esc ends a found Card's highlight (§7.2), and still does whatever else it does there.
    if (event.key === "Escape") store.clearFoundCard();
    if (board !== undefined && isSearchShortcut(event)) {
      event.preventDefault();
      topBar?.focusSearch();
      return;
    }
    if (isHelpShortcut(event)) {
      event.preventDefault();
      helpDialog.show();
      return;
    }
    const shortcut = historyShortcut(event);
    if (shortcut === null) return;
    event.preventDefault();
    void changeHistory(shortcut);
  }

  /** Undoes or redoes. A focused Card that this moves would lose the focus, and the keys of §7.5 with it. */
  async function changeHistory(shortcut: HistoryShortcut): Promise<void> {
    const row = rowOf(document.activeElement);
    if (shortcut === "undo") store.undo();
    else store.redo();
    await tick();
    if (row !== null && document.activeElement === document.body)
      refocusRow(row);
  }
</script>

<!-- A key released outside the window sends no keyup, so losing the focus lets go of it. -->
<svelte:window
  {onkeydown}
  {onpointerdown}
  onkeydowncapture={trackCtrl}
  onkeyupcapture={trackCtrl}
  onpointermovecapture={trackCtrl}
  onblur={() => holdCtrl(false)}
/>
<svelte:document {onpointerleave} />

<div class="app">
  <TopBar bind:this={topBar} {board} onhelp={() => helpDialog.show()} />
  {#if store.sessionEnded}
    <!-- No Dismiss: it says why nothing is fetched, until the page is loaded again. -->
    <div class="error" role="alert">
      <span>
        Your session has ended, so nothing is fetched. Your boards are still
        here. <a href="/">Sign in again</a>
      </span>
    </div>
  {/if}
  {#if store.error !== null}
    <div class="error" role="alert">
      <span>{store.error}</span>
      <button onclick={() => store.dismissError()}>Dismiss</button>
    </div>
  {/if}
  {#if sync.notice !== null}
    <div class="error" role="alert">
      <span>{sync.notice.message}</span>
      {#if sync.notice.offersLink}
        <button onclick={() => sync.turnOn()}>Link to Dropbox</button>
      {/if}
      <button onclick={() => sync.dismissNotice()}>Dismiss</button>
    </div>
  {/if}
  {#if shareLinks.undeleted > 0}
    <!-- No Dismiss: people can still open a Board its owner deleted. -->
    <div class="error" role="alert">
      <span>{undeletedText(shareLinks.undeleted)}</span>
      <button onclick={() => void shareLinks.deleteMarked()}>Try again</button>
    </div>
  {/if}
  <!-- Always there, so that a screen reader reads out the text put in it. -->
  <div role="status">
    {#if store.notice !== null}
      <div class="notice">
        <span>{store.notice}</span>
        <button onclick={() => store.dismissNotice()}>Dismiss</button>
      </div>
    {/if}
  </div>
  <!-- The keys of a focused Card or Pile row (§7.5), handled here once for all of them. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="main-area"
    class:board-locked={board?.locked}
    onkeydown={(event) => cardMoves.handleKey(event)}
    onfocusin={(event) => cardMoves.handleFocus(event)}
  >
    <PilesPanel {board} />
    <main>
      {#if board !== undefined}
        <BoardView {board} />
      {:else}
        <NoBoards />
      {/if}
    </main>
    {#if inspector !== undefined}
      <inspector.Panel {inspector} />
    {/if}
  </div>
</div>
<CardMoves bind:this={cardMoves} {board} />
<SyncDialog />
<HelpDialog bind:this={helpDialog} />

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  .error,
  .notice {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
  }

  .error {
    background: var(--color-error-bg);
  }

  .notice {
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }

  .notice span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .main-area {
    display: grid;
    flex: 1;
    grid-template-areas: "piles board inspector";
    grid-template-columns: auto minmax(0, 1fr) auto;
    min-height: 0;
  }

  main {
    grid-area: board;
    min-height: 0;
  }
</style>
