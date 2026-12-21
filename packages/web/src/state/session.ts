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
  OperationError,
  preferredCurrenciesOf,
  storeCountryOf,
  type ApplyResult,
  type CatalogEntry,
  type Changes,
  type Context,
  type FetchedPreview,
  type Id,
  type ItemType,
  type Item,
  type Operation,
  type Settings,
  type Sort,
  type Source,
  type SourceRow,
  type State,
  type Storage,
  type Theme,
} from "@sortpile/core";
import { SessionEndedError } from "../access/access.ts";
import type { Drop } from "../drag/types.ts";
import { carriedEntries, itemsWithEntries } from "../catalog/items.ts";
import { reasonOf } from "../errors.ts";
import { PartialFetchError, type FetchOperation } from "../sources/adapter.ts";
import {
  carriedPreviews,
  itemsWithNewMetadataUrl,
  itemsWithPreviews,
} from "../previews/items.ts";
import { STARTER_BOARD_NAME, STARTER_LIST_TITLE } from "../names.ts";
import { dropOperation } from "./drops.ts";

/** What a file uploaded to refresh Sources does: the Sources it refreshes with their rows, and the Sources it can't refresh, with why. */
export interface FileRefresh {
  readonly refreshes: readonly { sourceId: Id; rows: readonly SourceRow[] }[];
  readonly errors: readonly { sourceId: Id; message: string }[];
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
  /** While a Restore is being stored, other changes are ignored: they belong to the data replaced. */
  #restoring = false;
  readonly #storage: Storage;
  readonly #onChange: () => void;
  readonly #wantPreviews: (itemIds: readonly Id[]) => void;
  readonly #wantCatalogEntries: (itemIds: readonly Id[]) => void;
  #error: string | null = null;
  /** The Sources whose fetch is under way. */
  #refreshing = new Set<Id>();

  /**
   * `state` is what `storage.load()` returned. `onChange` runs after every change to what the getters
   * return. `wantPreviews` is given the Items that may need a preview fetched (§5.1): the Items a change
   * added or gave another Metadata URL (a catalog entry stored, too), and a Source's Items after its
   * refresh (§4.3). `wantCatalogEntries` is given the Items that may need a catalog entry looked up
   * (§5.5.4): every Item a change touched, and a Source's Items after its refresh.
   */
  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    onChange: () => void = () => {},
    wantPreviews: (itemIds: readonly Id[]) => void = () => {},
    wantCatalogEntries: (itemIds: readonly Id[]) => void = () => {},
  ) {
    this.#history = new History(state, ctx);
    this.#ctx = ctx;
    this.#storage = storage;
    this.#onChange = onChange;
    this.#wantPreviews = wantPreviews;
    this.#wantCatalogEntries = wantCatalogEntries;
  }

  get state(): State {
    return this.#history.state;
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

  /** Applies an operation. Returns its result, or `undefined` when it was impossible (and `error` says why). */
  do(op: Operation): ApplyResult | undefined {
    if (this.#restoring) return undefined;
    let result: ApplyResult;
    try {
      result = this.#history.do(op);
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
      this.#error = error.message;
      this.#onChange();
      return undefined;
    }
    this.#store(result);
    return result;
  }

  /**
   * Refreshes a Source (§4.3): fetches its rows with `fetch`, then applies the operation `operation`
   * names for it: `refreshSource`, or `topUpSource` for a fetch of its latest entries only. The fetch
   * itself is not an operation (§9.2): a failure only stores the error on the Source (§4.7), and its
   * Pile stays as it was. A fetch that finds the session ended (§7.10) stores nothing. A Source already being fetched, or deleted while its
   * fetch ran, is left alone.
   */
  async refresh(
    sourceId: Id,
    fetch: (source: Source) => Promise<SourceRow[]>,
    operation: (source: Source) => FetchOperation = () => "refreshSource",
  ): Promise<void> {
    const source = this.state.sources[sourceId];
    if (
      this.#restoring ||
      source === undefined ||
      this.#refreshing.has(sourceId)
    )
      return;
    this.#setRefreshing(sourceId, true);
    let rows: SourceRow[];
    let kind = operation(source);
    let partial: string | undefined;
    try {
      rows = await fetch(source);
    } catch (error) {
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
    this.do({ kind, sourceId, rows });
    if (partial !== undefined) this.#setSourceError(sourceId, partial);
    // Previews older than the cache age are fetched again too (§4.3).
    const refreshed = this.state.sources[sourceId];
    if (refreshed !== undefined) {
      this.#wantCatalogEntries(refreshed.itemIds);
      this.#wantPreviews(refreshed.itemIds);
    }
  }

  /**
   * Refreshes from a file the user uploaded to the Pile of `sourceId` (a Letterboxd export, §4.4).
   * `read` reads the file and says what it does, once the State it reads is current; the Source counts
   * as refreshing meanwhile, and a second upload to it is ignored, as a second fetch is. Then every
   * Source's `refreshSource` is applied as one operation, undone in one step, and the Sources the file
   * couldn't refresh get their messages and keep their Pile (§4.7).
   */
  async refreshFromFile(
    sourceId: Id,
    read: () => Promise<FileRefresh>,
  ): Promise<void> {
    if (
      this.#restoring ||
      this.state.sources[sourceId] === undefined ||
      this.#refreshing.has(sourceId)
    )
      return;
    this.#setRefreshing(sourceId, true);
    let result: FileRefresh;
    try {
      result = await read();
    } finally {
      this.#setRefreshing(sourceId, false);
    }
    this.#applyRefreshes(result);
  }

  #applyRefreshes({ refreshes, errors }: FileRefresh): void {
    if (this.#restoring) return;
    const operations = refreshes
      .filter(({ sourceId }) => this.state.sources[sourceId] !== undefined)
      .map(({ sourceId, rows }): Operation => ({
        kind: "refreshSource",
        sourceId,
        rows,
      }));
    if (operations.length > 0) this.do({ kind: "batch", operations });
    for (const { sourceId, message } of errors)
      this.#setSourceError(sourceId, message);
    const itemIds = refreshes.flatMap(
      ({ sourceId }) => this.state.sources[sourceId]?.itemIds ?? [],
    );
    if (itemIds.length > 0) {
      this.#wantCatalogEntries(itemIds);
      this.#wantPreviews(itemIds);
    }
  }

  /**
   * Stores fetched previews, keyed by Metadata URL, on the Items they belong to. Fetched data is not an
   * operation (§9.2), so this isn't undone. An Item the preview gave a `catalogQuery` (a GOG page's
   * product id) may then need its catalog entry looked up.
   */
  setPreviews(previews: ReadonlyMap<string, FetchedPreview>): void {
    if (this.#restoring) return;
    const before = this.#history.state;
    const items = itemsWithPreviews(before, previews);
    if (Object.keys(items).length === 0) return;
    this.#replaceItems(items);
    this.#write({ items });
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
    if (this.#restoring) return;
    const before = this.#history.state;
    const items = itemsWithEntries(before, entries);
    const ids = Object.keys(items);
    if (ids.length === 0) return;
    this.#replaceItems(items);
    this.#write({ items });
    this.#onChange();
    const moved = ids.filter(
      (id) => metadataUrl(before.items[id]!) !== metadataUrl(items[id]!),
    );
    if (moved.length > 0) this.#wantPreviews(moved);
  }

  /** Applies the operation a drag's drop makes (§8), if it makes one. */
  drop(drop: Drop): ApplyResult | undefined {
    const op = dropOperation(this.#history.state, drop);
    return op === null ? undefined : this.do(op);
  }

  undo(): void {
    if (this.#restoring) return;
    const before = this.#history.state;
    this.#store(this.#history.undo(), before);
  }

  redo(): void {
    if (this.#restoring) return;
    const before = this.#history.state;
    this.#store(this.#history.redo(), before);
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
    const rest = Object.fromEntries(
      Object.entries(this.#history.state.settings.pileSorts).filter(
        ([id]) => id !== pileId,
      ),
    );
    this.#setSettings({
      pileSorts: sort === null ? rest : { ...rest, [pileId]: sort },
    });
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
   * on first run, and after a Restore of a Backup that has none. A Store country already set stays.
   */
  fillStoreCountry(): void {
    if (this.#history.state.settings.storeCountry !== undefined) return;
    this.setStoreCountry(DEFAULT_STORE_COUNTRY_CODE);
  }

  /**
   * On a first run, with no Boards, Sources or Items, creates the starter Board with one empty List and
   * opens it (§3.1). It is stored without an undo step: undo on a fresh app has nothing to take back.
   */
  createStarterBoard(): void {
    const state = this.#history.state;
    const isEmpty =
      Object.keys(state.boards).length === 0 &&
      Object.keys(state.sources).length === 0 &&
      Object.keys(state.items).length === 0;
    if (!isEmpty || this.#restoring) return;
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
    this.#write(
      Object.fromEntries(
        [...keys].map((key) => [
          key,
          {
            ...touched[key as keyof Changes],
            ...added[key as keyof Changes],
          },
        ]),
      ) as Changes,
    );
    this.#onChange();
  }

  /**
   * Replaces all data with a Backup's (§11.4) and starts a new History, so the Restore can't be undone.
   * Rejects when it can't be stored, and then nothing has changed.
   */
  async restore(state: State): Promise<void> {
    this.#restoring = true;
    try {
      await this.#storage.replaceAll(state);
      this.#history = new History(state, this.#ctx);
      this.#error = null;
      this.#onChange();
    } finally {
      this.#restoring = false;
    }
  }

  dismissError(): void {
    this.#error = null;
    this.#onChange();
  }

  /** Changes Settings outside the history, and stores the fields changed. Unchanged fields do nothing. */
  #setSettings(fields: Partial<Settings>): void {
    if (this.#restoring) return;
    const state = this.#history.state;
    const changed = (Object.keys(fields) as (keyof Settings)[]).some(
      (key) => !Object.is(fields[key], state.settings[key]),
    );
    if (!changed) return;
    this.#history.replaceState({
      ...state,
      settings: { ...state.settings, ...fields },
    });
    this.#write({ settings: fields });
    this.#onChange();
  }

  #setRefreshing(sourceId: Id, on: boolean): void {
    const next = new Set(this.#refreshing);
    if (on) next.add(sourceId);
    else next.delete(sourceId);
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
    if (this.#restoring) return;
    const state = this.#history.state;
    const current = state.sources[sourceId];
    if (current === undefined) return;
    const source: Source = { ...current, lastError };
    this.#history.replaceState({
      ...state,
      sources: { ...state.sources, [sourceId]: source },
    });
    this.#write({ sources: { [sourceId]: source } });
    this.#onChange();
  }

  /**
   * Writes an operation's changes. After an undo or a redo, given the State `before` it, the catalog
   * entries and previews it would take away are kept (§9.2: fetches are not operations).
   */
  #store(result: ApplyResult | undefined, before?: State): void {
    if (result === undefined) return;
    if (result.changed) {
      const changes = changesOf(result);
      const touched = Object.keys(result.inverse.patch.items ?? {});
      const carried: Record<Id, Item> =
        before === undefined
          ? {}
          : this.#carried(before, result.state, touched);
      if (Object.keys(carried).length === 0) this.#write(changes);
      else {
        this.#replaceItems(carried);
        this.#write({ ...changes, items: { ...changes.items, ...carried } });
      }
      if (touched.length > 0) this.#wantCatalogEntries(touched);
      const wanted = itemsWithNewMetadataUrl(result);
      if (wanted.length > 0) this.#wantPreviews(wanted);
    }
    this.#onChange();
  }

  /**
   * The Items among `touched` that take back fetched data an undo or redo took away: catalog entries
   * first, since an entry gives a catalog-mode Item the Metadata URL its preview belongs to.
   */
  #carried(
    before: State,
    after: State,
    touched: readonly Id[],
  ): Record<Id, Item> {
    const entries = carriedEntries(before, after, touched);
    const withEntries: State =
      Object.keys(entries).length === 0
        ? after
        : { ...after, items: { ...after.items, ...entries } };
    return {
      ...entries,
      ...carriedPreviews(before, withEntries, touched),
    };
  }

  /** Puts `items` into the current State without an operation, for data that isn't undone (§9.2). */
  #replaceItems(items: Readonly<Record<Id, Item>>): void {
    const state = this.#history.state;
    this.#history.replaceState({
      ...state,
      items: { ...state.items, ...items },
    });
  }

  #write(changes: Changes): void {
    this.#storage.write(changes).catch((error: unknown) => {
      // The screen is now ahead of what is stored, and a reload would lose the change.
      this.#error = `A change could not be saved${reasonOf(error)}. Reloading shows what is stored.`;
      this.#onChange();
    });
  }
}
