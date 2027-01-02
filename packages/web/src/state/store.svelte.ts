import type {
  AddPageOperation,
  ApplyResult,
  Context,
  Filter,
  Id,
  Item,
  ItemsToPlace,
  ItemType,
  Operation,
  PageDestination,
  PageOutcome,
  SessionResponse,
  State,
  Storage,
  SyncState,
  Sort,
  Theme,
} from "@sortpile/core";
import {
  filterMatcher,
  itemsToPlace,
  placedItemIds,
  placingCard,
  storeCountryCode,
  textMatcher,
} from "@sortpile/core";
import { createContext } from "svelte";
import { fetchAccess, onSessionEnded } from "../access/access.ts";
import {
  loadCollapsedLists,
  NO_COLLAPSED_LISTS,
  pruneCollapsedLists,
  saveCollapsedLists,
  withCollapsed,
} from "../collapsedLists.ts";
import {
  fetchCatalogMatches,
  fetchCompletionTimes,
} from "../catalog/client.ts";
import { CompletionTimesLoader } from "../catalog/completionTimes.ts";
import { CatalogMatcher } from "../catalog/matcher.ts";
import { browserDeviceStorage, type DeviceStorage } from "../deviceStorage.ts";
import type { DragSource, Drop } from "../drag/types.ts";
import { fetchPreviews } from "../previews/client.ts";
import { PreviewLoader } from "../previews/loader.ts";
import type {
  MultiSourceFile,
  RefreshChoice,
  SourceFile,
} from "../sources/adapter.ts";
import {
  adapterFor,
  fetchOperation,
  fetchRows,
  needsUpload,
} from "../sources/adapters.ts";
import { loadNews, saveSeenVersion } from "../seenVersion.ts";
import { addedText } from "./addItems.ts";
import { movedToBoardText } from "./listToBoard.ts";
import { LoadingTracker, NOT_LOADING, type PileLoading } from "./loading.ts";
import { piles } from "./piles.ts";
import { hasNoData, Session } from "./session.ts";
import { emptiesPile, sourcesDueForAutoRefresh } from "./sources.ts";
import type { TabMessage } from "./tabMessage.ts";

/** What uploading an export of several Sources to a Pile did (§4.4): to how many Piles, from which file. */
export interface ExportUpload {
  /** Without those it emptied. */
  readonly pilesRefreshed: number;
  /** The Piles the person chose to empty, as the file has nothing for them. */
  readonly pilesEmptied: number;
  /** The Piles the person chose to leave as they were. */
  readonly pilesLeft: number;
  /** A Pile that the upload refreshed: the one it was uploaded to, unless that was left as it was. */
  readonly refreshedId: Id;
  readonly file: MultiSourceFile;
}

/**
 * The app's one store: a `Session` made reactive. Components read `state`, `canUndo`, `canRedo` and
 * `error` and `search`, and change them only through its methods, never through `apply` or `Storage`.
 */
export class AppStore {
  /** Replaced whole after each change, never mutated, so `$state.raw` suffices. */
  state: State;
  canUndo: boolean;
  canRedo: boolean;
  error: string | null;
  /** The Sources being fetched now. */
  refreshing: ReadonlySet<Id>;
  /** How the person got in (§7.10): `open` until the server says otherwise. Never stored. */
  access: SessionResponse = $state.raw({ access: "open" });
  /** Whether a request found the session ended: until the page is loaded again, nothing is fetched. */
  sessionEnded = $state(false);
  /** Whether the user hasn't opened this version's notes (§7.1). Kept in this browser only. */
  hasNews: boolean;
  /** The text search of the open Board (§7.5). Never stored, and cleared when another Board opens. */
  #search = $state("");
  /**
   * The Card a Placed Pile row found (§7.2), highlighted until the next click elsewhere or Esc. Never
   * stored, and cleared when another Board opens.
   */
  #foundCardId: Id | null = $state(null);
  /** The Lists collapsed to their header (§7.6): on this device only, never in Settings, a Backup or undo. */
  #collapsedLists: ReadonlySet<Id> = $state.raw(NO_COLLAPSED_LISTS);
  /**
   * The List the app last had to show a Card in (§7.12): its Column keeps it open longest. A new object
   * each time, so that showing the same List again lays its Column out again. Never stored.
   */
  #shownList: { readonly listId: Id } | null = $state.raw(null);

  /**
   * What the last command, or pages that waited (§18.8), did, when the screen alone doesn't show it (§3.2): until it is dismissed, the
   * next operation, undo or redo, or all data is replaced, or another Board opens. An automatic
   * refresh leaves it. Never stored.
   */
  #notice: string | null = $state(null);

  readonly #session: Session;
  /** How far each Pile's catalog entries and previews have loaded; a Pile with nothing waiting has no entry (§7.2). */
  loading: ReadonlyMap<Id, PileLoading>;
  /** The Metadata URLs the server answered with an error this session, with the error (§5.4). */
  previewErrors: ReadonlyMap<string, string>;
  /** Counts the changes of what the matcher waits for, so that `isCatalogWaiting` re-reads when waiting ends. */
  #catalogEpoch = $state(0);
  /** How many times all data was replaced (see `Session.replacements`). */
  replacements = $state(0);
  /** Told after every change that Sync uploads. */
  #onCounted: () => void = () => {};
  /** Tells the other tabs what this one has stored. */
  #announce: (message: TabMessage) => void = () => {};
  readonly #loadingTracker = new LoadingTracker();
  readonly #previews: PreviewLoader;
  readonly #catalog: CatalogMatcher;
  readonly #completionTimes: CompletionTimesLoader;
  /** Whether the browser agreed to keep the data (§11.2); `undefined` before it was asked. */
  readonly persisted: () => Promise<boolean | undefined>;
  /** What only this device keeps, outside the State: the collapsed Lists, the Columns' widths and the version seen. */
  readonly device: DeviceStorage;

  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    persisted: () => Promise<boolean | undefined>,
    device: DeviceStorage = browserDeviceStorage,
  ) {
    this.device = device;
    this.persisted = persisted;
    const previews = new PreviewLoader({
      state: () => this.#session.state,
      fetch: fetchPreviews,
      // Until the setting is chosen, the default country (§5.7.3).
      country: () =>
        storeCountryCode(this.#session.state.settings.storeCountry),
      store: (fetched) => this.#session.setPreviews(fetched),
      onchange: () => this.#updateLoading(),
    });
    this.#previews = previews;
    const catalog = new CatalogMatcher({
      state: () => this.#session.state,
      fetch: fetchCatalogMatches,
      store: (entries) => this.#session.setCatalogEntries(entries),
      onchange: () => {
        this.#catalogEpoch++;
        this.#updateLoading();
      },
    });
    this.#catalog = catalog;
    const completionTimes = new CompletionTimesLoader({
      state: () => this.#session.state,
      fetch: fetchCompletionTimes,
      store: (times) => this.#session.setCompletionTimes(times),
    });
    this.#completionTimes = completionTimes;
    const session = new Session(
      state,
      storage,
      ctx,
      () => this.#sync(),
      (itemIds) => void previews.load(itemIds),
      (itemIds) => void catalog.load(itemIds),
      () => this.#onCounted(),
      (itemIds) => void completionTimes.load(itemIds),
      (message) => this.#announce(message),
    );
    this.#session = session;
    this.state = $state.raw(session.state);
    this.canUndo = $state(session.canUndo);
    this.canRedo = $state(session.canRedo);
    this.error = $state(session.error);
    this.refreshing = $state.raw(session.refreshing);
    // Lists that are gone lose their entry on load, so the key doesn't grow forever.
    const collapsed = loadCollapsedLists(device);
    this.#collapsedLists = pruneCollapsedLists(
      collapsed,
      (id) => state.lists[id] !== undefined,
    );
    if (this.#collapsedLists !== collapsed)
      saveCollapsedLists(this.#collapsedLists, device);
    // The State as it was loaded, before a first run gets its starter Board.
    this.hasNews = $state(loadNews(hasNoData(state), device));
    this.loading = $state.raw(NOT_LOADING);
    this.previewErrors = $state.raw(previews.failures());
    onSessionEnded(() => {
      this.sessionEnded = true;
      previews.stop();
      catalog.stop();
      completionTimes.stop();
    });
  }

  /**
   * Whether the Item's catalog lookup is queued, under way or waiting for a retry (§12.2). Reactive: a view
   * that asks re-renders when it stops waiting. Ask only about the few Items that need it, as it is read per call.
   */
  isCatalogWaiting(item: Item): boolean {
    void this.#catalogEpoch;
    return this.#catalog.isWaiting(item);
  }

  /** Recounts the Items that wait: once per pass and per settled request, not once per Item. */
  #updateLoading(): void {
    if (this.#previews.failureCount !== this.previewErrors.size)
      this.previewErrors = this.#previews.failures();
    if (this.loading === undefined) return;
    this.loading = this.#loadingTracker.update(
      piles(this.#session.state),
      (item) => this.#catalog.isWaiting(item) || this.#previews.isWaiting(item),
    );
  }

  get search(): string {
    return this.#search;
  }

  setSearch(query: string): void {
    this.#search = query;
  }

  clearSearch(): void {
    this.#search = "";
  }

  get foundCardId(): Id | null {
    return this.#foundCardId;
  }

  /**
   * Finds the Card that places an Item on the open Board (§7.2): its own, or a Duplicate's. The search
   * is cleared when it hides that Card, and so is the Board's filter, so that the Card shows. Returns its
   * id, or undefined when the Item isn't Placed there.
   */
  findCard(itemId: Id): Id | undefined {
    const { activeBoardId } = this.state.settings;
    const board =
      activeBoardId === null ? undefined : this.state.boards[activeBoardId];
    const card = placingCard(this.state, board, itemId);
    const item = card && this.state.items[card.itemId];
    if (board === undefined || card === undefined || item === undefined)
      return undefined;
    if (!filterMatcher(board.filter, this.state.sources)(item))
      this.do({ kind: "setBoardFilter", boardId: board.id, filter: null });
    if (!textMatcher(this.#search)(card, item)) this.clearSearch();
    this.#foundCardId = card.id;
    this.showList(card.listId);
    return card.id;
  }

  /** Whether a List is collapsed to its header (§7.6). */
  isCollapsed(listId: Id): boolean {
    return this.#collapsedLists.has(listId);
  }

  /** Collapses a List to its header or opens it again, on this device only (§7.6). */
  setCollapsed(listId: Id, collapsed: boolean): void {
    const next = withCollapsed(this.#collapsedLists, listId, collapsed);
    if (next === this.#collapsedLists) return;
    this.#collapsedLists = next;
    saveCollapsedLists(next, this.device);
  }

  get shownList(): { readonly listId: Id } | null {
    return this.#shownList;
  }

  /**
   * Opens a List the app must show a Card in (§7.12): a collapsed one opens, and its Column keeps it open
   * longest, so that one shrunk for lack of room opens too. The Column lays out again on the next tick.
   */
  showList(listId: Id): void {
    this.setCollapsed(listId, false);
    this.#shownList = { listId };
  }

  clearFoundCard(): void {
    this.#foundCardId = null;
  }

  /** Applies an operation. Those given the same `step`, one after the other, are undone as one. */
  do(op: Operation, step?: object): ApplyResult | undefined {
    this.#notice = null;
    return this.#session.do(op, step);
  }

  get notice(): string | null {
    return this.#notice;
  }

  dismissNotice(): void {
    this.#notice = null;
  }

  /**
   * Adds the Items picked earlier to a List of the open Board, or to a new one, as one undo step, and says how
   * many (§7.2). Those deleted, Placed or made Duplicates since they were picked are left out, and with none
   * left nothing happens.
   */
  addItems(
    picked: ItemsToPlace,
    to: { readonly listId: Id } | { readonly newListTitle: string },
  ): void {
    const { activeBoardId } = this.state.settings;
    if (activeBoardId === null) return;
    const still = itemsToPlace(
      this.state.items,
      placedItemIds(this.state, this.state.boards[activeBoardId]),
      picked.itemIds,
    );
    const { itemIds } = still;
    // Nothing is left: no empty List, and no message.
    if (itemIds.length === 0) return;
    const before = "listId" in to ? this.state.lists[to.listId] : undefined;
    const added = this.do(
      "listId" in to
        ? { kind: "placeItems", itemIds, listId: to.listId }
        : {
            kind: "placeItemsInNewList",
            itemIds,
            boardId: activeBoardId,
            title: to.newListTitle,
          },
    );
    if (added === undefined) return;
    const listId = "listId" in to ? to.listId : added.createdIds[0]!;
    const list = added.state.lists[listId];
    if (list === undefined) return;
    this.#notice = addedText(
      list.cardIds.length - (before?.cardIds.length ?? 0),
      list.title,
      picked.duplicates + still.duplicates,
    );
  }

  /** Moves a List to another Board (§3.2) and says so, as the open Board stays. Returns whether it moved. */
  moveListToBoard(listId: Id, toBoardId: Id): boolean {
    const before = this.state;
    const moved = this.do({ kind: "moveListToBoard", listId, toBoardId });
    const list = before.lists[listId];
    const board = before.boards[toBoardId];
    if (moved === undefined || list === undefined || board === undefined)
      return false;
    this.#notice = movedToBoardText(before, list, board);
    return true;
  }

  /** Adds a page handed over by another program (§18.3): where it went, once stored, or undefined when it isn't. */
  addPage(op: AddPageOperation): Promise<PageOutcome | undefined> {
    this.#notice = null;
    return this.#session.addPage(op);
  }

  /** Loads what another tab changed. Resolves to whether a change can be stored now. */
  catchUp(): Promise<boolean> {
    return this.#session.catchUp();
  }

  /** Moves a Card for another program (§18.6). Resolves to whether that is stored. */
  moveCardTo(cardId: Id, destination: PageDestination): Promise<boolean> {
    this.#notice = null;
    return this.#session.moveCardTo(cardId, destination);
  }

  /** Shows a message as the notice. */
  say(message: string): void {
    this.#notice = message;
  }

  drop(drop: Drop): void {
    // One that changes nothing is no operation, so the notice stays.
    if (this.#session.drop(drop) !== undefined) this.#notice = null;
  }

  undo(): void {
    this.#notice = null;
    this.#session.undo();
  }

  redo(): void {
    this.#notice = null;
    this.#session.redo();
  }

  /** Asks the server how the person got in. Run once, after the app has rendered. */
  async loadAccess(): Promise<void> {
    this.access = await fetchAccess();
  }

  /** Fetches the previews that Items lack or that have grown old (§5.1). Run once, when the app opens. */
  loadPreviews(): Promise<void> {
    return this.#previews.load();
  }

  /** Looks up the catalog entries that Items lack (§5.5.4). Run once, when the app opens. */
  loadCatalogEntries(): Promise<void> {
    return this.#catalog.load();
  }

  /**
   * Fetches the completion times that Items lack or that have grown old (§5.8). Run once, when the app
   * opens. Nothing waits for it.
   */
  loadCompletionTimes(): Promise<void> {
    return this.#completionTimes.load();
  }

  /**
   * Fetches a Source again and applies what changed (§4.3): a full refresh, or a top-up for a Source
   * whose fetch holds only its latest entries (the Letterboxd diary's RSS feed).
   */
  refreshSource(sourceId: Id): Promise<void> {
    this.#notice = null;
    return this.#refresh(sourceId, false);
  }

  /** An `automatic` refresh isn't a change of the user's (§17.3). */
  #refresh(sourceId: Id, automatic: boolean): Promise<void> {
    return this.#session.refresh(sourceId, fetchRows, fetchOperation, {
      automatic,
    });
  }

  /** Shows a message on a Source's Pile header, as a failed fetch's (§4.7): a new Source's partial first fetch. */
  setSourceError(sourceId: Id, message: string): void {
    this.#session.setSourceError(sourceId, message);
  }

  /** "Refresh all" (§4.4): every Source at once, except those that need a file. */
  refreshAll(): Promise<void> {
    this.#notice = null;
    return this.#refreshEach(Object.keys(this.state.sources), false);
  }

  /** Refreshes the Sources with automatic refresh on that are due (§4.4). Run once, when the app opens. */
  refreshDue(now: number = Date.now()): Promise<void> {
    return this.#refreshEach(sourcesDueForAutoRefresh(this.state, now), true);
  }

  async #refreshEach(
    sourceIds: readonly Id[],
    automatic: boolean,
  ): Promise<void> {
    const fetchable = sourceIds.filter((id) => {
      const source = this.state.sources[id];
      return source !== undefined && !needsUpload(source);
    });
    await Promise.all(fetchable.map((id) => this.#refresh(id, automatic)));
  }

  /**
   * Refreshes from a file uploaded to the Pile of `sourceId` (§4.4): that Source alone, or, from an
   * export of several, every Source it holds. Returns, for such an export, how many Piles it refreshed and
   * the file, so the Pile can offer its parts that aren't Sources yet. A file that can't be used leaves the
   * Piles as they are, shows why on this Pile (§4.7) and returns undefined. An export that doesn't say whose
   * it is refreshes only the Sources that `choose` answers with, of those it could; with none, nothing
   * changes and it returns undefined.
   */
  async refreshFromUpload(
    sourceId: Id,
    upload: File,
    choose: (choices: readonly RefreshChoice[]) => Promise<ReadonlySet<Id>>,
  ): Promise<ExportUpload | undefined> {
    const source = this.state.sources[sourceId];
    const reader =
      source === undefined ? undefined : adapterFor(source.kind)?.file;
    if (reader === undefined) return undefined;
    this.#notice = null;
    let done: ExportUpload | undefined;
    const applied = await this.#session.refreshFromFile(sourceId, async () => {
      let file: SourceFile;
      try {
        file = await reader.read(upload);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { refreshes: [], errors: [{ sourceId, message }] };
      }
      if (file.holds === "one") {
        // As the Source is now: a synced copy may have deleted it while the file was read.
        const current = this.state.sources[sourceId];
        const message =
          current === undefined ? undefined : file.refusal?.(current.config);
        return message === undefined
          ? { refreshes: [{ sourceId, rows: file.rows }], errors: [] }
          : { refreshes: [], errors: [{ sourceId, message }] };
      }
      const plan = file.refresh(this.state, sourceId);
      if (!("choices" in plan)) {
        if (plan.accepted)
          done = {
            pilesRefreshed: plan.refreshes.length,
            pilesEmptied: 0,
            pilesLeft: 0,
            refreshedId: sourceId,
            file,
          };
        return plan;
      }
      const chosen = await choose(plan.choices);
      // As the data is now: a synced copy may have deleted a Source while the person chose.
      const choices = plan.choices.filter(
        (choice) => this.state.sources[choice.sourceId] !== undefined,
      );
      const refreshes = choices.filter(({ sourceId: id }) => chosen.has(id));
      const first = refreshes[0];
      if (first !== undefined) {
        const pilesEmptied = refreshes.filter((choice) =>
          emptiesPile(this.state, choice),
        ).length;
        done = {
          pilesRefreshed: refreshes.length - pilesEmptied,
          pilesEmptied,
          pilesLeft: choices.length - refreshes.length,
          refreshedId: chosen.has(sourceId) ? sourceId : first.sourceId,
          file,
        };
      }
      return { refreshes, errors: [] };
    });
    return applied ? done : undefined;
  }

  createBoard(name: string): Id | undefined {
    return this.#session.createBoard(name);
  }

  openBoard(boardId: Id): void {
    this.#session.openBoard(boardId);
  }

  setPilesPanelOpen(open: boolean): void {
    this.#session.setPilesPanelOpen(open);
  }

  setPilesPanelWidth(width: number): void {
    this.#session.setPilesPanelWidth(width);
  }

  openPile(pileId: Id): void {
    this.#session.openPile(pileId);
  }

  closePile(): void {
    this.#session.closePile();
  }

  setPileSort(pileId: Id, sort: Sort): void {
    this.#session.setPileSort(pileId, sort);
  }

  setPileFilter(pileId: Id, filter: Filter): void {
    this.#session.setPileFilter(pileId, filter);
  }

  /** Types the Item a "Type?" chip is on, and its kin, and remembers the mapping (§5.5.1). */
  assignPageType(itemId: Id, type: ItemType): void {
    this.#notice = null;
    this.#session.assignPageType(itemId, type);
  }

  setTheme(theme: Theme): void {
    this.#session.setTheme(theme);
  }

  setStoreCountry(code: string): void {
    this.#session.setStoreCountry(code);
  }

  setPreferredCurrencies(currencies: readonly string[]): void {
    this.#session.setPreferredCurrencies(currencies);
  }

  addPreferredCurrency(currency: string): void {
    this.#session.addPreferredCurrency(currency);
  }

  /** Fills a missing Store country with the default (§5.7.3). */
  fillStoreCountry(): void {
    this.#session.fillStoreCountry();
  }

  /** The user opened the version's notes: no more dot, now or in a later visit (§7.1). */
  markNewsSeen(): void {
    this.hasNews = false;
    saveSeenVersion(this.device);
  }

  /** On a first run, creates the starter Board with one empty List and opens it (§3.1). */
  createStarterBoard(): void {
    this.#session.createStarterBoard();
  }

  /** The Store country the previews are asked for (§5.7.3): the setting, until it is set the default. */
  get storeCountry(): string {
    // Through `this.state`, which the components track; the Session's own state isn't reactive.
    return storeCountryCode(this.state.settings.storeCountry);
  }

  /**
   * Whether the active Board shows prices (§5.7.7): its Show/Hide prices toggle, which the Piles panel
   * follows too. With no Board open, prices show.
   */
  get showPrices(): boolean {
    const { activeBoardId } = this.state.settings;
    return (
      (activeBoardId === null
        ? undefined
        : this.state.boards[activeBoardId]?.showPrices) ?? true
    );
  }

  /** Whether the open Board is locked (§3.6). */
  get boardLocked(): boolean {
    const { activeBoardId } = this.state.settings;
    return (
      activeBoardId !== null &&
      this.state.boards[activeBoardId]?.locked === true
    );
  }

  /** Whether a drag may start: on a locked Board, not one that could only end in a change to it (§3.6). */
  canDrag({ kind }: DragSource): boolean {
    return kind === "board" || kind === "pile" || !this.boardLocked;
  }

  /** Replaces all data with a Backup's (§11.4), then fetches the catalog entries, previews and completion times its Items lack. */
  async restore(state: State): Promise<void> {
    await this.#session.restore(state);
    this.#notice = null;
    this.#completeData();
  }

  /** Fills in what data from elsewhere may lack: a Backup from before I3b has no Store country. */
  #completeData(): void {
    this.fillStoreCountry();
    void this.loadCatalogEntries();
    void this.loadPreviews();
    void this.loadCompletionTimes();
  }

  /**
   * Replaces all data with a downloaded synced copy's (§17.2.5), as `restore` does but for the
   * device-only settings. Returns `false` when a change stored meanwhile would be lost.
   */
  async takeSyncedCopy(state: State, sync: SyncState): Promise<boolean> {
    if (!(await this.#session.takeSyncedCopy(state, sync))) return false;
    this.#notice = null;
    this.#completeData();
    return true;
  }

  /** Takes in what another tab says it has stored, or looks for it when given `null` (§11.6). */
  takeIn(message: TabMessage): Promise<void> {
    return this.#session.takeIn(message);
  }

  /** Gives `announce`, the only one, what this tab stores from now on, for the other tabs to take in. */
  onStored(announce: (message: TabMessage) => void): void {
    this.#announce = announce;
  }

  /** Runs `listener`, the only one, after every change that Sync uploads (§17.3). */
  onCountedChange(listener: () => void): void {
    this.#onCounted = listener;
  }

  dismissError(): void {
    this.#session.dismissError();
  }

  #sync(): void {
    const { activeBoardId } = this.#session.state.settings;
    if (activeBoardId !== this.state.settings.activeBoardId) {
      this.clearSearch();
      this.clearFoundCard();
      this.#notice = null;
    }
    // It may say that something was done which then couldn't be stored (§11.6).
    const { error } = this.#session;
    if (error !== null && error !== this.error) this.#notice = null;
    this.state = this.#session.state;
    this.canUndo = this.#session.canUndo;
    this.canRedo = this.#session.canRedo;
    this.error = error;
    this.refreshing = this.#session.refreshing;
    this.replacements = this.#session.replacements;
  }
}

/** `App`, or `SharedBoard` on a Share link's page, provides the store; any component below it gets it with `getStore()`. */
export const [getStore, setStore] = createContext<AppStore>();
