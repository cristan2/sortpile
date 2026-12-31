import {
  apply,
  changesOf,
  DEFAULT_STORE_COUNTRY_CODE,
  isKnownCurrency,
  History,
  metadataUrl,
  NO_OPEN_PILE_ID,
  PILES_WIDTH_MAX,
  PILES_WIDTH_MIN,
  ReplacedDataError,
  OperationError,
  pageOutcome,
  preferredCurrenciesOf,
  storeCountryOf,
  type AddPageOperation,
  type ApplyResult,
  type CatalogEntry,
  type Changes,
  type Context,
  type FetchedCompletionTimes,
  type FetchedPreview,
  type Filter,
  type Id,
  type ItemType,
  type Item,
  type Operation,
  type PageDestination,
  type PageOutcome,
  type Settings,
  type Sort,
  type Source,
  type SourceRow,
  type State,
  type Storage,
  type SyncState,
  type Theme,
  type WriteOptions,
} from "@sortpile/core";
import { SessionEndedError } from "../access/access.ts";
import type { Drop } from "../drag/types.ts";
import {
  carriedCompletionTimes,
  itemsWithCompletionTimes,
} from "../catalog/completionTimes.ts";
import { carriedEntries, itemsWithEntries } from "../catalog/items.ts";
import { reasonOf } from "../errors.ts";
import { PartialFetchError, type FetchOperation } from "../sources/adapter.ts";
import {
  carriedPreviews,
  itemsWithNewMetadataUrl,
  itemsWithPreviews,
} from "../previews/items.ts";
import { STARTER_BOARD_NAME, STARTER_LIST_TITLE } from "../names.ts";
import { isDeviceOnly, withDeviceSettings } from "../sync/deviceSettings.ts";
import { dropOperation } from "./drops.ts";

/** A Source an uploaded file refreshes, with its rows. */
export interface SourceRefresh {
  readonly sourceId: Id;
  readonly rows: readonly SourceRow[];
}

/** What a file uploaded to refresh Sources does: the Sources it refreshes with their rows, and the Sources it can't refresh, with why. */
export interface FileRefresh {
  readonly refreshes: readonly SourceRefresh[];
  readonly errors: readonly { sourceId: Id; message: string }[];
}

/** A copy of what Settings keep by Pile id, with this Pile's value, or without an entry for `null`. */
function withEntry<T>(
  map: Readonly<Record<Id, T>>,
  pileId: Id,
  value: T | null,
): Record<Id, T> {
  const rest = Object.fromEntries(
    Object.entries(map).filter(([id]) => id !== pileId),
  );
  return value === null ? rest : { ...rest, [pileId]: value };
}

/** How a write is made. A `quiet` one doesn't tell the user when a synced copy taken in another tab refused it. */
interface WriteMode extends WriteOptions {
  readonly quiet?: boolean;
}

/** Whether there are no Boards, Sources or Items, as on a first run (§3.1). */
export function hasNoData(state: State): boolean {
  return [state.boards, state.sources, state.items].every(
    (records) => Object.keys(records).length === 0,
  );
}

/**
 * The running app's data: the State in a `History`, written through to `Storage` after every change
 * (§9, §11.1). It has no Svelte in it, so it is tested without a browser; `AppStore` makes it reactive.
 *
 * Writes are not awaited: `Storage` applies them in order. A failed write or an impossible operation
 * becomes `error`, a message for the user, and the rest of the app keeps going.
 */
export class Session {
  #history: History;
  readonly #ctx: Context;
  /**
   * How many replacements of all data are under way (a Restore, a download, a reload). Meanwhile other
   * changes are ignored: they belong to the data replaced.
   */
  #replacing = 0;
  #replacements = 0;
  readonly #storage: Storage;
  readonly #onChange: () => void;
  readonly #wantPreviews: (itemIds: readonly Id[]) => void;
  readonly #wantCatalogEntries: (itemIds: readonly Id[]) => void;
  readonly #onCounted: () => void;
  readonly #wantCompletionTimes: (itemIds: readonly Id[]) => void;
  #error: string | null = null;
  /** Whether a write failed, so that the data here is ahead of what is stored, until it is loaded or replaced. */
  #unstored = false;
  /** The Sources whose fetch is under way. */
  #refreshing = new Set<Id>();
  /** Those of them that the user asked for, also when an automatic refresh had begun already (§17.3). */
  readonly #askedFor = new Set<Id>();

  /**
   * `state` is what `storage.load()` returned. `onChange` runs after every change to what the getters
   * return. `wantPreviews` is given the Items that may need a preview fetched (§5.1): the Items a change
   * added or gave another Metadata URL (a catalog entry stored, too), and a Source's Items after its
   * refresh (§4.3), or one that a page handed over updated (§18.6). `wantCatalogEntries` is given the Items that may need a catalog entry looked up
   * (§5.5.4): every Item a change touched, and a Source's Items after its refresh. `onCounted` runs after
   * every change that Sync uploads (§17.3). `wantCompletionTimes` is given the Items that may need
   * completion times fetched (§5.8): those that got a catalog entry, and every Item a change touched.
   */
  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    onChange: () => void = () => {},
    wantPreviews: (itemIds: readonly Id[]) => void = () => {},
    wantCatalogEntries: (itemIds: readonly Id[]) => void = () => {},
    onCounted: () => void = () => {},
    wantCompletionTimes: (itemIds: readonly Id[]) => void = () => {},
  ) {
    this.#history = new History(state, ctx);
    this.#ctx = ctx;
    this.#storage = storage;
    this.#onChange = onChange;
    this.#wantPreviews = wantPreviews;
    this.#wantCatalogEntries = wantCatalogEntries;
    this.#onCounted = onCounted;
    this.#wantCompletionTimes = wantCompletionTimes;
  }

  get state(): State {
    return this.#history.state;
  }

  /** How many times all data was replaced: by a Restore, a download, or a reload after another tab's. */
  get replacements(): number {
    return this.#replacements;
  }

  get canUndo(): boolean {
    return this.#history.canUndo;
  }

  get canRedo(): boolean {
    return this.#history.canRedo;
  }

  /** The Sources being fetched now. A new Set after every change, so it can be compared by identity. */
  get refreshing(): ReadonlySet<Id> {
    return this.#refreshing;
  }

  /** The latest problem to show the user, until `dismissError`. */
  get error(): string | null {
    return this.#error;
  }

  /**
   * Applies an operation. Returns its result, or `undefined` when it was impossible (and `error` says why).
   * Those given the same `step` are undone as one (see `History.do`).
   */
  do(op: Operation, step?: object): ApplyResult | undefined {
    return this.#do(op, true, step);
  }

  /** `do`, saying whether the operation counts as a change (§17.3): an automatic refresh doesn't. */
  #do(op: Operation, counts: boolean, step?: object): ApplyResult | undefined {
    if (this.#replacing > 0) return undefined;
    let result: ApplyResult;
    try {
      result = this.#history.do(op, step);
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
      this.#error = error.message;
      this.#onChange();
      return undefined;
    }
    void this.#store(result, { counts });
    return result;
  }

  /**
   * Refreshes a Source (§4.3): fetches its rows with `fetch`, then applies the operation `operation`
   * names for it: `refreshSource`, or `topUpSource` for a fetch of its latest entries only. The fetch
   * itself is not an operation (§9.2): a failure only stores the error on the Source (§4.7), and its
   * Pile stays as it was. A fetch that finds the session ended (§7.10) stores nothing. A Source already being fetched, or deleted while its
   * fetch ran, is left alone. An `automatic` refresh doesn't count as a change (§17.3).
   */
  async refresh(
    sourceId: Id,
    fetch: (source: Source) => Promise<SourceRow[]>,
    operation: (source: Source) => FetchOperation = () => "refreshSource",
    { automatic = false }: { readonly automatic?: boolean } = {},
  ): Promise<void> {
    const source = this.state.sources[sourceId];
    if (!automatic && this.#replacing === 0 && source !== undefined)
      this.#askedFor.add(sourceId);
    if (
      this.#replacing > 0 ||
      source === undefined ||
      this.#refreshing.has(sourceId)
    )
      return;
    this.#setRefreshing(sourceId, true);
    let rows: SourceRow[];
    let kind = operation(source);
    let partial: string | undefined;
    let counts: boolean;
    try {
      rows = await fetch(source);
      counts = this.#askedFor.has(sourceId);
    } catch (error) {
      counts = this.#askedFor.has(sourceId);
      this.#setRefreshing(sourceId, false);
      if (error instanceof SessionEndedError) return;
      if (!(error instanceof PartialFetchError)) {
        const message =
          error instanceof Error && error.message !== ""
            ? error.message
            : "The Source could not be fetched. Try again later.";
        this.#setSourceError(sourceId, message);
        return;
      }
      // Part of the Source came: it tops the Pile up, so what the missing part holds stays.
      rows = error.rows;
      kind = "topUpSource";
      partial = error.message;
    }
    this.#setRefreshing(sourceId, false);
    if (this.state.sources[sourceId] === undefined) return;
    this.#do({ kind, sourceId, rows }, counts);
    if (partial !== undefined) this.#setSourceError(sourceId, partial);
    // Previews older than the cache age are fetched again too (§4.3).
    const refreshed = this.state.sources[sourceId];
    if (refreshed !== undefined) {
      this.#wantCatalogEntries(refreshed.itemIds);
      this.#wantPreviews(refreshed.itemIds);
    }
  }

  /**
   * Refreshes from a file the user uploaded to the Pile of `sourceId` (§4.4).
   * `read` reads the file and says what it does, once the State it reads is current; the Source counts
   * as refreshing meanwhile, and a second upload to it is ignored, as a second fetch is. Then every
   * Source's `refreshSource` is applied as one operation, undone in one step, and the Sources the file
   * couldn't refresh get their messages and keep their Pile (§4.7). Returns whether it was applied: not when
   * another copy of the data is replacing this one.
   */
  async refreshFromFile(
    sourceId: Id,
    read: () => Promise<FileRefresh>,
  ): Promise<boolean> {
    if (
      this.#replacing > 0 ||
      this.state.sources[sourceId] === undefined ||
      this.#refreshing.has(sourceId)
    )
      return false;
    this.#setRefreshing(sourceId, true);
    let result: FileRefresh;
    try {
      result = await read();
    } finally {
      this.#setRefreshing(sourceId, false);
    }
    return this.#applyRefreshes(result);
  }

  #applyRefreshes({ refreshes, errors }: FileRefresh): boolean {
    if (this.#replacing > 0) return false;
    const operations = refreshes
      .filter(({ sourceId }) => this.state.sources[sourceId] !== undefined)
      .map(({ sourceId, rows }): Operation => ({
        kind: "refreshSource",
        sourceId,
        rows,
      }));
    if (
      operations.length > 0 &&
      this.do({ kind: "batch", operations }) === undefined
    )
      return false;
    for (const { sourceId, message } of errors)
      this.#setSourceError(sourceId, message);
    const itemIds = refreshes.flatMap(
      ({ sourceId }) => this.state.sources[sourceId]?.itemIds ?? [],
    );
    if (itemIds.length > 0) {
      this.#wantCatalogEntries(itemIds);
      this.#wantPreviews(itemIds);
    }
    return true;
  }

  /**
   * Stores fetched previews, keyed by Metadata URL, on the Items they belong to. Fetched data is not an
   * operation (§9.2), so this isn't undone. An Item the preview gave a `catalogQuery` (a GOG page's
   * product id) may then need its catalog entry looked up.
   */
  setPreviews(previews: ReadonlyMap<string, FetchedPreview>): void {
    if (this.#replacing > 0) return;
    const before = this.#history.state;
    const items = itemsWithPreviews(before, previews);
    if (Object.keys(items).length === 0) return;
    this.#replaceItems(items);
    void this.#write({ items }, { counts: false });
    this.#onChange();
    const queried = Object.values(items)
      .filter(
        (item) => before.items[item.id]?.catalogQuery !== item.catalogQuery,
      )
      .map((item) => item.id);
    if (queried.length > 0) this.#wantCatalogEntries(queried);
  }

  /**
   * Stores catalog entries found, keyed by query (`catalogQueryKey`), on the Items that need them
   * (§5.5.4). Fetched data is not an operation (§9.2), so this isn't undone. An Item in catalog mode
   * then has the entry's Metadata URL, so its preview is fetched from there.
   */
  setCatalogEntries(entries: ReadonlyMap<string, CatalogEntry>): void {
    if (this.#replacing > 0) return;
    const before = this.#history.state;
    const items = itemsWithEntries(before, entries);
    const ids = Object.keys(items);
    if (ids.length === 0) return;
    this.#replaceItems(items);
    void this.#write({ items }, { counts: false });
    this.#onChange();
    const moved = ids.filter(
      (id) => metadataUrl(before.items[id]!) !== metadataUrl(items[id]!),
    );
    if (moved.length > 0) this.#wantPreviews(moved);
    this.#wantCompletionTimes(ids);
  }

  /**
   * Stores fetched completion times, keyed by IGDB game id, on the Items of those games (§5.8). Fetched data
   * is not an operation (§9.2), so this isn't undone.
   */
  setCompletionTimes(times: ReadonlyMap<string, FetchedCompletionTimes>): void {
    if (this.#replacing > 0) return;
    const items = itemsWithCompletionTimes(this.#history.state, times);
    if (Object.keys(items).length === 0) return;
    this.#replaceItems(items);
    void this.#write({ items }, { counts: false });
    this.#onChange();
  }

  /**
   * Adds a page handed over by another program (§18.3) and resolves, once that is stored, to where it went.
   * Resolves to undefined when it isn't stored, so that the sender keeps the page: also when an earlier
   * change wasn't, as the page may then be here without being stored.
   */
  async addPage(op: AddPageOperation): Promise<PageOutcome | undefined> {
    if (!(await this.#caughtUp())) return undefined;
    const outcome = pageOutcome(this.state, op);
    if (!(await this.#doStored(op))) return undefined;
    // An updated Item keeps its Metadata URL, so nothing else asks for what its lookup hasn't answered yet.
    if (outcome.kind !== "repeated" && outcome.item !== undefined)
      this.#wantPreviews([outcome.item.itemId]);
    return outcome;
  }

  /** Moves a Card to the end of another List of its Board, or to a new one (§18.6). Resolves to whether that is stored. */
  async moveCardTo(cardId: Id, destination: PageDestination): Promise<boolean> {
    if (!(await this.#caughtUp())) return false;
    return this.#doStored(
      "listId" in destination
        ? {
            kind: "moveCard",
            cardId,
            toListId: destination.listId,
            toIndex: this.state.lists[destination.listId]?.cardIds.length ?? 0,
          }
        : {
            kind: "moveCardToNewList",
            cardId,
            title: destination.newListTitle,
          },
    );
  }

  /**
   * Loads the data again first when another tab has changed it: a List written from the old data would lose
   * the other tab's Cards. Resolves to whether a change can be stored now.
   */
  async #caughtUp(): Promise<boolean> {
    if (!this.#canStore) return false;
    try {
      if (!(await this.#storage.isCurrent())) await this.reload();
    } catch (error) {
      console.error("sortpile could not read its data.", error);
      return false;
    }
    return this.#canStore;
  }

  get #canStore(): boolean {
    return this.#replacing === 0 && !this.#unstored;
  }

  /**
   * Applies an operation that another program asked for, and resolves to whether the data then holds it,
   * stored. One that is impossible, or refused because a synced copy came in between (§17.2.5), leaves no
   * error for the user: the program is told.
   */
  async #doStored(op: Operation): Promise<boolean> {
    if (!this.#canStore) return false;
    let result: ApplyResult;
    try {
      result = this.#history.do(op);
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
      return false;
    }
    const stored = result.changed
      ? this.#store(result, { quiet: true })
      : // Writes nothing, but is refused as any write is when this tab's data has been replaced.
        this.#write({ settings: {} }, { counts: false, quiet: true });
    // A write before it may have failed meanwhile.
    return (await stored) && !this.#unstored;
  }

  /** Applies the operation a drag's drop makes (§8), if it makes one. */
  drop(drop: Drop): ApplyResult | undefined {
    const op = dropOperation(this.#history.state, drop);
    return op === null ? undefined : this.do(op);
  }

  undo(): void {
    if (this.#replacing > 0) return;
    const before = this.#history.state;
    void this.#store(this.#history.undo(), { before });
  }

  redo(): void {
    if (this.#replacing > 0) return;
    const before = this.#history.state;
    void this.#store(this.#history.redo(), { before });
  }

  /** Creates a Board and opens it. Returns its id, or `undefined` when it was impossible. */
  createBoard(name: string): Id | undefined {
    const id = this.do({ kind: "createBoard", name })?.createdIds[0];
    if (id !== undefined) this.openBoard(id);
    return id;
  }

  /** Opens a Board. Switching isn't an operation (§9.2), so it isn't undone. */
  openBoard(boardId: Id): void {
    this.#setSettings({ activeBoardId: boardId });
  }

  /** Opens or collapses the Piles panel (§7.1). */
  setPilesPanelOpen(pilesPanelOpen: boolean): void {
    this.#setSettings({ pilesPanelOpen });
  }

  /** Sets the open Piles panel's width, within its limits (§7.1). A view setting, so not undone. */
  setPilesPanelWidth(width: number): void {
    this.#setSettings({
      pilesPanelWidth: Math.round(
        Math.min(PILES_WIDTH_MAX, Math.max(PILES_WIDTH_MIN, width)),
      ),
    });
  }

  /** Opens a Pile in the Piles panel, which shows one at a time (§7.2). */
  openPile(openPileId: Id): void {
    this.#setSettings({ openPileId });
  }

  /** Closes the open Pile, so that none is open (§7.2). */
  closePile(): void {
    this.#setSettings({ openPileId: NO_OPEN_PILE_ID });
  }

  /** Sorts a Pile, or puts it back in its Initial order with `null`. A view setting, so not undone (§10.4). */
  setPileSort(pileId: Id, sort: Sort): void {
    const { pileSorts } = this.#history.state.settings;
    this.#setSettings({ pileSorts: withEntry(pileSorts, pileId, sort) });
  }

  /** Filters a Pile, or shows all of it with `null`. A view setting like its sort, so not undone (§10.3). */
  setPileFilter(pileId: Id, filter: Filter): void {
    const { pileFilters } = this.#history.state.settings;
    this.#setSettings({ pileFilters: withEntry(pileFilters, pileId, filter) });
  }

  /**
   * The owner's answer to a "Type?" chip (§5.5.1): the Item takes `type`, as does every other Item with no
   * Type whose page gave the same JSON-LD type, in one undoable step. The pair is remembered in
   * `typeMappings`, a setting, so it is not undone.
   */
  assignPageType(itemId: Id, type: ItemType): void {
    const state = this.#history.state;
    const pageType = state.items[itemId]?.pageType;
    if (pageType === undefined) return;
    const operations: Operation[] = Object.values(state.items)
      .filter(
        (item) =>
          item.type === undefined &&
          item.pageType === pageType &&
          item.targetUrl !== undefined,
      )
      .map((item) => ({ kind: "editItem", itemId: item.id, type }));
    if (operations.length > 0) this.do({ kind: "batch", operations });
    this.#setSettings({
      typeMappings: { ...state.settings.typeMappings, [pageType]: type },
    });
  }

  setTheme(theme: Theme): void {
    this.#setSettings({ theme });
  }

  /** Sets the Store country (§5.7.3), a code of core's table. A setting, so not undone. */
  setStoreCountry(storeCountry: string): void {
    this.#setSettings({ storeCountry: storeCountryOf(storeCountry).code });
  }

  /** Replaces the Preferred currencies (§5.7.4), without repeats. A setting, so not undone. */
  setPreferredCurrencies(currencies: readonly string[]): void {
    this.#setSettings({
      preferredCurrencies: [...new Set(currencies)].filter(isKnownCurrency),
    });
  }

  /** Adds a currency to the Preferred currencies if it isn't there (§5.7.4). Not undone. */
  addPreferredCurrency(currency: string): void {
    const current = preferredCurrenciesOf(this.#history.state.settings);
    if (current.includes(currency) || !isKnownCurrency(currency)) return;
    this.setPreferredCurrencies([...current, currency]);
  }

  /**
   * Fills a missing Store country with the default, Romania, whatever the browser's locale (§5.7.3):
   * on first run, and after a Restore of a Backup that has none. A Store country already set stays. It
   * doesn't count as a change (§17.3): every browser fills in the same.
   */
  fillStoreCountry(): void {
    if (this.#history.state.settings.storeCountry !== undefined) return;
    this.#setSettings(
      { storeCountry: DEFAULT_STORE_COUNTRY_CODE },
      { counts: false },
    );
  }

  /**
   * On a first run, with no Boards, Sources or Items, creates the starter Board with one empty List and
   * opens it (§3.1). It is stored without an undo step: undo on a fresh app has nothing to take back. It
   * doesn't count as a change (§17.3).
   */
  createStarterBoard(): void {
    const state = this.#history.state;
    if (!hasNoData(state) || this.#replacing > 0) return;
    const board = apply(
      state,
      { kind: "createBoard", name: STARTER_BOARD_NAME },
      this.#ctx,
    );
    const boardId = board.createdIds[0]!;
    const list = apply(
      board.state,
      { kind: "addList", boardId, title: STARTER_LIST_TITLE },
      this.#ctx,
    );
    this.#history.replaceState(list.state);
    // One write for both, so that a failed or interrupted write can't store the Board without its List,
    // which the next load, no longer empty, would leave so. Both read the final State's records.
    const touched = changesOf({ state: list.state, inverse: board.inverse });
    const added = changesOf(list);
    const keys = new Set([...Object.keys(touched), ...Object.keys(added)]);
    void this.#write(
      Object.fromEntries(
        [...keys].map((key) => [
          key,
          {
            ...touched[key as keyof Changes],
            ...added[key as keyof Changes],
          },
        ]),
      ) as Changes,
      { counts: false },
    );
    this.#onChange();
  }

  /**
   * Replaces all data with a Backup's (§11.4) and starts a new History, so the Restore can't be undone.
   * Rejects when it can't be stored, and then nothing has changed.
   */
  async restore(state: State): Promise<void> {
    this.#replacing++;
    try {
      await this.#storage.replaceAll(state);
      this.#history = new History(state, this.#ctx);
      this.#unstored = false;
      this.#replacements++;
      this.#error = null;
      this.#onChange();
    } finally {
      this.#replacing--;
    }
    this.#onCounted();
  }

  /**
   * Replaces all data with a downloaded synced copy's, except this browser's device-only settings
   * (§17.4), and starts a new History (§17.2.5). Returns `false`, changing nothing, when a change was
   * stored after `sync.changeCount` was read. The device-only settings stored stay stored, since another
   * tab may have changed them, and those this tab shows stay shown.
   */
  async takeSyncedCopy(copy: State, sync: SyncState): Promise<boolean> {
    this.#replacing++;
    try {
      const stored = (await this.#storage.snapshot()).state.settings;
      if (
        !(await this.#storage.replaceWithSyncedCopy(
          withDeviceSettings(copy, stored),
          sync,
        ))
      )
        return false;
      this.#history = new History(
        withDeviceSettings(copy, this.state.settings),
        this.#ctx,
      );
      this.#unstored = false;
      this.#replacements++;
      this.#onChange();
      return true;
    } finally {
      this.#replacing--;
    }
  }

  /**
   * Loads the stored data again after another tab has replaced it with the synced copy (§17.2.5), and
   * starts a new History. This tab's open Board and Pile stay as they are, if they still exist.
   */
  async reload(): Promise<void> {
    this.#replacing++;
    try {
      const state = await this.#storage.load();
      this.#history = new History(
        withDeviceSettings(state, this.state.settings),
        this.#ctx,
      );
      this.#unstored = false;
      this.#replacements++;
      this.#onChange();
    } finally {
      this.#replacing--;
    }
  }

  dismissError(): void {
    this.#error = null;
    this.#onChange();
  }

  /**
   * Changes Settings outside the history, and stores the fields changed. Unchanged fields do nothing.
   * It counts as a change unless every field changed is device-only (§17.4), or `counts` says so.
   */
  #setSettings(
    fields: Partial<Settings>,
    { counts = true }: WriteOptions = {},
  ): void {
    if (this.#replacing > 0) return;
    const state = this.#history.state;
    const changed = (Object.keys(fields) as (keyof Settings)[]).filter(
      (key) => !Object.is(fields[key], state.settings[key]),
    );
    if (changed.length === 0) return;
    this.#history.replaceState({
      ...state,
      settings: { ...state.settings, ...fields },
    });
    void this.#write(
      { settings: fields },
      { counts: counts && !changed.every(isDeviceOnly) },
    );
    this.#onChange();
  }

  #setRefreshing(sourceId: Id, on: boolean): void {
    const next = new Set(this.#refreshing);
    if (on) next.add(sourceId);
    else {
      next.delete(sourceId);
      this.#askedFor.delete(sourceId);
    }
    this.#refreshing = next;
    this.#onChange();
  }

  /**
   * Stores the message of a fetch that gave only part of a new Source (`PartialFetchError`) on it, as a
   * refresh's would be.
   */
  setSourceError(sourceId: Id, message: string): void {
    this.#setSourceError(sourceId, message);
  }

  /** Stores a failed fetch's message on its Source, outside the history, as a fetch isn't an operation (§9.2). */
  #setSourceError(sourceId: Id, lastError: string): void {
    if (this.#replacing > 0) return;
    const state = this.#history.state;
    const current = state.sources[sourceId];
    if (current === undefined) return;
    const source: Source = { ...current, lastError };
    this.#history.replaceState({
      ...state,
      sources: { ...state.sources, [sourceId]: source },
    });
    void this.#write({ sources: { [sourceId]: source } }, { counts: false });
    this.#onChange();
  }

  /**
   * Writes an operation's changes. After an undo or a redo, given the State `before` it, the catalog
   * entries, previews and completion times it would take away are kept (§9.2: fetches are not operations).
   * Resolves as `#write` does.
   */
  #store(
    result: ApplyResult | undefined,
    {
      before,
      counts = true,
      quiet = false,
    }: WriteMode & { readonly before?: State } = {},
  ): Promise<boolean> {
    let stored = Promise.resolve(true);
    if (result === undefined) return stored;
    if (result.changed) {
      const changes = changesOf(result);
      const touched = Object.keys(result.inverse.patch.items ?? {});
      const carried: Record<Id, Item> =
        before === undefined
          ? {}
          : this.#carried(before, result.state, touched);
      if (Object.keys(carried).length === 0)
        stored = this.#write(changes, { counts, quiet });
      else {
        this.#replaceItems(carried);
        stored = this.#write(
          { ...changes, items: { ...changes.items, ...carried } },
          { counts, quiet },
        );
      }
      if (touched.length > 0) this.#wantCatalogEntries(touched);
      const wanted = itemsWithNewMetadataUrl(result);
      if (wanted.length > 0) this.#wantPreviews(wanted);
      if (touched.length > 0) this.#wantCompletionTimes(touched);
    }
    this.#onChange();
    return stored;
  }

  /**
   * The Items among `touched` that take back fetched data an undo or redo took away: catalog entries
   * first, since an entry gives a catalog-mode Item the Metadata URL its preview belongs to, and any Item the
   * game its completion times are of.
   */
  #carried(
    before: State,
    after: State,
    touched: readonly Id[],
  ): Record<Id, Item> {
    const carried: Record<Id, Item> = {};
    let current = after;
    for (const carry of [
      carriedEntries,
      carriedPreviews,
      carriedCompletionTimes,
    ]) {
      const items = carry(before, current, touched);
      if (Object.keys(items).length === 0) continue;
      Object.assign(carried, items);
      current = { ...current, items: { ...current.items, ...items } };
    }
    return carried;
  }

  /** Puts `items` into the current State without an operation, for data that isn't undone (§9.2). */
  #replaceItems(items: Readonly<Record<Id, Item>>): void {
    const state = this.#history.state;
    this.#history.replaceState({
      ...state,
      items: { ...state.items, ...items },
    });
  }

  /**
   * Writes changes, and resolves to whether they are stored; it never rejects.
   */
  async #write(
    changes: Changes,
    { counts = true, quiet = false }: WriteMode,
  ): Promise<boolean> {
    const written = this.#storage.write(changes, { counts });
    if (counts) this.#onCounted();
    try {
      await written;
      return true;
    } catch (error) {
      // This tab shows data that is gone, so it loads what replaced it. Fetched data is fetched again
      // when due; a change of the user's is lost, and the message below says so.
      if (error instanceof ReplacedDataError) {
        this.reload().catch((reason: unknown) =>
          console.error("sortpile could not load its data again.", reason),
        );
        if (!counts || quiet) return false;
      } else this.#unstored = true;
      // The screen is now ahead of what is stored, and a reload would lose the change.
      this.#error =
        error instanceof ReplacedDataError
          ? "Your last change was not saved, because another tab had just taken the synced copy. The copy shows now: make the change again."
          : `A change could not be saved${reasonOf(error)}. Reloading shows what is stored.`;
      this.#onChange();
      return false;
    }
  }
}
