import {
  apply,
  changesOf,
  DEFAULT_STORE_COUNTRY_CODE,
  isKnownCurrency,
  isPile,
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
  type VersionStep,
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
import type { TabMessage } from "./tabMessage.ts";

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

/** How a write is made. */
interface WriteMode extends WriteOptions {
  /** Whether the user isn't told when it is refused, as another tab had changed the data. */
  readonly quiet?: boolean;
  /** Makes the change again on the data loaded after a refusal, for one the user needn't know of. */
  readonly again?: () => void;
}

/** What the user reads when a change of theirs was refused, or came while the data was being loaded again. */
const NOT_SAVED =
  "Your last change was not saved, because another tab had changed your data. What is stored shows now: make the change again.";

/** Whether Settings hold any that other tabs take in too: not only device-only ones (§17.4). */
function hasShared(settings: Partial<Settings> | undefined): boolean {
  return Object.keys(settings ?? {}).some(
    (key) => !isDeviceOnly(key as keyof Settings),
  );
}

/** Whether there are no Boards, Sources, Own piles or Items, as on a first run (§3.1). */
export function hasNoData(state: State): boolean {
  return [state.boards, state.sources, state.piles, state.items].every(
    (records) => Object.keys(records).length === 0,
  );
}

/**
 * The running app's data: the State in a `History`, written through to `Storage` after every change
 * (§9, §11.1). It has no Svelte in it, so it is tested without a browser; `AppStore` makes it reactive.
 *
 * Writes are not awaited: `Storage` applies them in order. A failed write or an impossible operation
 * becomes `error`, a message for the user, and the rest of the app keeps going.
 *
 * Each tab has a Session of its own on the same stored data. One whose data is old has its writes refused,
 * and then loads the data again; `takeIn` keeps it from getting old, by taking in what the others store.
 */
export class Session {
  #history: History;
  readonly #ctx: Context;
  /**
   * How many replacements of all data are under way (a Restore, a download, a reload). Meanwhile other
   * changes are ignored: they belong to the data replaced.
   */
  #replacing = 0;
  /** What waits for the replacements under way to end. */
  #afterReplacing: (() => void)[] = [];
  /** The reload under way, which is one of them. */
  #reloading: Promise<void> | undefined;
  /** The changes to make again once it ends. */
  #again: (() => void)[] = [];
  #replacements = 0;
  readonly #storage: Storage;
  readonly #onChange: () => void;
  readonly #wantPreviews: (itemIds: readonly Id[]) => void;
  readonly #wantCatalogEntries: (itemIds: readonly Id[]) => void;
  readonly #onCounted: () => void;
  readonly #wantCompletionTimes: (itemIds: readonly Id[]) => void;
  readonly #announce: (message: TabMessage) => void;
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
   * All three are also given the Items that another tab changed, and every Item after a reload. `announce`
   * tells the other tabs what this one has stored, for their `takeIn`.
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
    announce: (message: TabMessage) => void = () => {},
  ) {
    this.#history = new History(state, ctx);
    this.#ctx = ctx;
    this.#storage = storage;
    this.#onChange = onChange;
    this.#wantPreviews = wantPreviews;
    this.#wantCatalogEntries = wantCatalogEntries;
    this.#onCounted = onCounted;
    this.#wantCompletionTimes = wantCompletionTimes;
    this.#announce = announce;
  }

  get state(): State {
    return this.#history.state;
  }

  /** How many times all data was replaced: by a Restore, a download, or a reload (see `reload`). */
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
    if (this.#isIgnored(counts)) return undefined;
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
   * Whether a change is ignored, because all data is being replaced. The user is told of one of theirs that
   * a reload took: they didn't ask for that, as they do for a Restore.
   */
  #isIgnored(isUsers = true): boolean {
    if (this.#replacing === 0) return false;
    // The message of a failed write, which may be why the data is loaded, stays while it shows.
    const isTold = this.#unstored && this.#error !== null;
    if (isUsers && this.#reloading !== undefined && !isTold) {
      this.#error = NOT_SAVED;
      this.#onChange();
    }
    return true;
  }

  /**
   * Whether a change that isn't an operation can't be made now, as all data is being replaced. Given to a
   * reload, `again` makes it once that ends.
   */
  #isPutOff(again: () => void): boolean {
    if (this.#reloading !== undefined) this.#again.push(again);
    return this.#replacing > 0;
  }

  /** Waits for the reload under way, if there is one. */
  async #reloaded(): Promise<void> {
    await this.#reloading?.catch(() => {});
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
    // Only then, so that the Source otherwise shows as refreshing at once.
    if (this.#reloading !== undefined) await this.#reloaded();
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
      await this.#reloaded();
      counts = this.#askedFor.has(sourceId);
    } catch (error) {
      await this.#reloaded();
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
      await this.#reloaded();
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
    const again = () => this.setPreviews(previews);
    if (this.#isPutOff(again)) return;
    const before = this.#history.state;
    const items = itemsWithPreviews(before, previews);
    if (Object.keys(items).length === 0) return;
    this.#storeFetched(items, again);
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
    const again = () => this.setCatalogEntries(entries);
    if (this.#isPutOff(again)) return;
    const before = this.#history.state;
    const items = itemsWithEntries(before, entries);
    const ids = Object.keys(items);
    if (ids.length === 0) return;
    this.#storeFetched(items, again);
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
    const again = () => this.setCompletionTimes(times);
    if (this.#isPutOff(again)) return;
    const items = itemsWithCompletionTimes(this.#history.state, times);
    if (Object.keys(items).length > 0) this.#storeFetched(items, again);
  }

  /** Puts Items with fetched data on them in place of the same ones. `again` does so on other data. */
  #storeFetched(items: Readonly<Record<Id, Item>>, again: () => void): void {
    this.#replaceItems(items);
    void this.#write({ items }, { counts: false, keepsVersion: true, again });
    this.#onChange();
  }

  /**
   * Adds a page handed over by another program (§18.3) and resolves, once that is stored, to where it went.
   * Resolves to undefined when it isn't stored, so that the sender keeps the page: also when an earlier
   * change wasn't, as the page may then be here without being stored.
   */
  async addPage(op: AddPageOperation): Promise<PageOutcome | undefined> {
    if (!(await this.catchUp())) return undefined;
    const outcome = pageOutcome(this.state, op);
    if (!(await this.#doStored(op))) return undefined;
    // An updated Item keeps its Metadata URL, so nothing else asks for what its lookup hasn't answered yet.
    if (outcome.kind !== "repeated" && outcome.item !== undefined)
      this.#wantPreviews([outcome.item.itemId]);
    return outcome;
  }

  /** Moves a Card to the end of another List of its Board, or to a new one (§18.6). Resolves to whether that is stored. */
  moveCardTo(cardId: Id, destination: PageDestination): Promise<boolean> {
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
   * Loads the data again first when another tab has changed it: a change made to the old data would be
   * refused. Resolves to whether a change can be stored now.
   */
  async catchUp(): Promise<boolean> {
    await this.#reloaded();
    if (!this.#canStore) return false;
    try {
      await this.#reloadIfOld();
    } catch (error) {
      console.error("sortpile could not read its data.", error);
      return false;
    }
    return this.#canStore;
  }

  async #reloadIfOld(): Promise<void> {
    if (!(await this.#storage.isCurrent())) await this.reload();
  }

  /**
   * Takes in what another tab says it has stored (§11.6). When its records fit the data here, they are put
   * into it. Otherwise, or given `null`, the data is loaded again, unless it is what is stored already.
   *
   * It doesn't wait for a drag or an open editor: the user's own change would only be refused then.
   */
  async takeIn(message: TabMessage): Promise<void> {
    // The data under way may be from before or after what the message tells of.
    while (this.#replacing > 0)
      await new Promise<void>((resolve) => this.#afterReplacing.push(resolve));
    if (
      message === null ||
      message.schemaVersion !== this.#storage.schemaVersion ||
      !this.#storage.follow(message)
    )
      return this.#reloadIfOld();
    const { before, after, changes } = message;
    const { state } = this;
    if (before === after) {
      // Settings outside an operation: they leave the undo history valid.
      const settings = { ...state.settings, ...changes.settings };
      this.#history.replaceState(
        withDeviceSettings({ ...state, settings }, state.settings),
      );
      this.#onChange();
      return;
    }
    const changed = apply(
      state,
      { kind: "restore", patch: changes },
      this.#ctx,
    );
    // A new History: undo puts whole records back, and would take the other tab's change away again.
    this.#history = new History(
      withDeviceSettings(changed.state, state.settings),
      this.#ctx,
    );
    this.#onChange();
    // Fetched data isn't told of, so this tab asks for what the Items lack.
    this.#wantFetched(Object.keys(changes.items ?? {}));
  }

  #wantFetched(itemIds: readonly Id[]): void {
    if (itemIds.length === 0) return;
    this.#wantCatalogEntries(itemIds);
    this.#wantPreviews(itemIds);
    this.#wantCompletionTimes(itemIds);
  }

  get #canStore(): boolean {
    return this.#replacing === 0 && !this.#unstored;
  }

  /**
   * Applies an operation that another program asked for, and resolves to whether the data then holds it,
   * stored. One that is impossible, or refused because another tab's change came in between, leaves no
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
        this.#write(
          { settings: {} },
          { counts: false, keepsVersion: true, quiet: true },
        );
    // A write before it may have failed meanwhile.
    return (await stored) && !this.#unstored;
  }

  /** Applies the operation a drag's drop makes (§8), if it makes one. */
  drop(drop: Drop): ApplyResult | undefined {
    const op = dropOperation(this.#history.state, drop);
    return op === null ? undefined : this.do(op);
  }

  undo(): void {
    if (this.#isIgnored()) return;
    const before = this.#history.state;
    void this.#store(this.#history.undo(), { before });
  }

  redo(): void {
    if (this.#isIgnored()) return;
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
    this.#setSettings(({ boards }) =>
      Object.hasOwn(boards, boardId) ? { activeBoardId: boardId } : {},
    );
  }

  /** Opens or collapses the Piles panel (§7.1). */
  setPilesPanelOpen(pilesPanelOpen: boolean): void {
    this.#setSettings(() => ({ pilesPanelOpen }));
  }

  /** Sets the open Piles panel's width, within its limits (§7.1). A view setting, so not undone. */
  setPilesPanelWidth(width: number): void {
    this.#setSettings(() => ({
      pilesPanelWidth: Math.round(
        Math.min(PILES_WIDTH_MAX, Math.max(PILES_WIDTH_MIN, width)),
      ),
    }));
  }

  /** Opens a Pile in the Piles panel, which shows one at a time (§7.2). */
  openPile(openPileId: Id): void {
    this.#setSettings((state) =>
      isPile(state, openPileId) ? { openPileId } : {},
    );
  }

  /** Closes the open Pile, so that none is open (§7.2). */
  closePile(): void {
    this.#setSettings(() => ({ openPileId: NO_OPEN_PILE_ID }));
  }

  /** Sorts a Pile, or puts it back in its Initial order with `null`. A view setting, so not undone (§10.4). */
  setPileSort(pileId: Id, sort: Sort): void {
    this.#setSettings((state) =>
      isPile(state, pileId)
        ? { pileSorts: withEntry(state.settings.pileSorts, pileId, sort) }
        : {},
    );
  }

  /** Filters a Pile, or shows all of it with `null`. A view setting like its sort, so not undone (§10.3). */
  setPileFilter(pileId: Id, filter: Filter): void {
    this.#setSettings((state) =>
      isPile(state, pileId)
        ? { pileFilters: withEntry(state.settings.pileFilters, pileId, filter) }
        : {},
    );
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
    this.#setSettings(({ settings }) => ({
      typeMappings: { ...settings.typeMappings, [pageType]: type },
    }));
  }

  setTheme(theme: Theme): void {
    this.#setSettings(() => ({ theme }));
  }

  /** Sets the Store country (§5.7.3), a code of core's table. A setting, so not undone. */
  setStoreCountry(storeCountry: string): void {
    this.#setSettings(() => ({
      storeCountry: storeCountryOf(storeCountry).code,
    }));
  }

  /** Replaces the Preferred currencies (§5.7.4), without repeats. A setting, so not undone. */
  setPreferredCurrencies(currencies: readonly string[]): void {
    this.#setSettings(() => ({
      preferredCurrencies: [...new Set(currencies)].filter(isKnownCurrency),
    }));
  }

  /** Adds a currency to the Preferred currencies if it isn't there (§5.7.4). Not undone. */
  addPreferredCurrency(currency: string): void {
    if (!isKnownCurrency(currency)) return;
    this.#setSettings(({ settings }) => {
      const current = preferredCurrenciesOf(settings);
      return current.includes(currency)
        ? {}
        : { preferredCurrencies: [...current, currency] };
    });
  }

  /**
   * Fills a missing Store country with the default, Romania, whatever the browser's locale (§5.7.3):
   * on first run, and after a Restore of a Backup that has none. A Store country already set stays. It
   * doesn't count as a change (§17.3): every browser fills in the same.
   */
  fillStoreCountry(): void {
    this.#setSettings(
      ({ settings }) =>
        settings.storeCountry === undefined
          ? { storeCountry: DEFAULT_STORE_COUNTRY_CODE }
          : {},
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
      this.#endReplacing();
    }
    this.#announce(null);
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
      this.#endReplacing();
    }
  }

  #endReplacing(): void {
    this.#replacing--;
    if (this.#replacing > 0) return;
    const again = this.#again;
    this.#again = [];
    for (const change of again) change();
    const waiting = this.#afterReplacing;
    this.#afterReplacing = [];
    for (const resolve of waiting) resolve();
  }

  /**
   * Loads the stored data again, after another tab has changed it or a write failed, and starts a new
   * History. This tab's open Board and Pile stay as they are, if they still exist. The fetched data and the
   * Settings that were refused, or came meanwhile, are then stored on it. Joins a reload under way: no write
   * is made meanwhile, so that one loads all that the caller knows of.
   */
  reload(): Promise<void> {
    this.#reloading ??= this.#reload();
    return this.#reloading;
  }

  async #reload(): Promise<void> {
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
    } catch (error) {
      // There is nothing to store them on.
      this.#again = [];
      throw error;
    } finally {
      this.#reloading = undefined;
      this.#endReplacing();
    }
    this.#wantFetched(Object.keys(this.state.items));
  }

  dismissError(): void {
    this.#error = null;
    this.#onChange();
  }

  /**
   * Changes Settings outside the history, and stores the fields changed. Unchanged fields do nothing.
   * It counts as a change unless every field changed is device-only (§17.4), or `counts` says so. `change`
   * gives the fields for a State, which is another one when they are stored `again` after a reload. That
   * stores unchanged ones too: a reload keeps this tab's device-only ones, which aren't stored yet.
   */
  #setSettings(
    change: (state: State) => Partial<Settings>,
    { counts = true, again = false } = {},
  ): void {
    const retry = () => this.#setSettings(change, { counts, again: true });
    if (this.#isPutOff(retry)) return;
    const state = this.#history.state;
    const fields = change(state);
    const changed = (Object.keys(fields) as (keyof Settings)[]).filter(
      (key) => again || !Object.is(fields[key], state.settings[key]),
    );
    if (changed.length === 0) return;
    this.#history.replaceState({
      ...state,
      settings: { ...state.settings, ...fields },
    });
    void this.#write(
      { settings: fields },
      {
        counts: counts && !changed.every(isDeviceOnly),
        keepsVersion: true,
        again: retry,
      },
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
    const again = () => this.#setSourceError(sourceId, lastError);
    if (this.#isPutOff(again)) return;
    const state = this.#history.state;
    const current = state.sources[sourceId];
    if (current === undefined) return;
    const source: Source = { ...current, lastError };
    this.#history.replaceState({
      ...state,
      sources: { ...state.sources, [sourceId]: source },
    });
    void this.#write(
      { sources: { [sourceId]: source } },
      { counts: false, keepsVersion: true, again },
    );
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
   * Writes changes, tells the other tabs of them, and resolves to whether they are stored; it never rejects.
   */
  async #write(changes: Changes, mode: WriteMode): Promise<boolean> {
    const { counts = true, keepsVersion = false } = mode;
    const whole = this.#withOpenBoard(changes);
    const written = this.#storage.write(whole, { counts, keepsVersion });
    if (counts) this.#onCounted();
    let step: VersionStep;
    try {
      step = await written;
    } catch (error) {
      this.#notStored(error, mode);
      return false;
    }
    // Every tab fetches fetched data for itself.
    if (!keepsVersion || hasShared(changes.settings)) {
      const { schemaVersion } = this.#storage;
      this.#announce({ ...step, schemaVersion, changes: whole });
    }
    return true;
  }

  /**
   * Changes that delete a Board, with the Board open here. The one stored as open may be one that another
   * tab opened, and if that is the one deleted, the stored data would name a Board it doesn't have.
   */
  #withOpenBoard(changes: Changes): Changes {
    if (!Object.values(changes.boards ?? {}).includes(null)) return changes;
    const { activeBoardId } = this.state.settings;
    return { ...changes, settings: { ...changes.settings, activeBoardId } };
  }

  /**
   * After a write that wasn't stored, this tab shows what isn't there. So it loads the data again, also
   * because the writes after it would all be refused.
   */
  #notStored(
    error: unknown,
    { counts = true, keepsVersion = false, quiet = false, again }: WriteMode,
  ): void {
    if (error instanceof ReplacedDataError) {
      if (again !== undefined) this.#again.push(again);
      // Refused because the one before it failed, whose message says so already.
      const isTold = this.#unstored && this.#reloading !== undefined;
      if (counts && !quiet && again === undefined && !isTold)
        this.#error = NOT_SAVED;
    } else {
      this.#unstored = true;
      // Fetched data and Settings that failed leave the version as it was, so the app goes on without.
      this.#error = keepsVersion
        ? `A change could not be saved${reasonOf(error)}. Reloading shows what is stored.`
        : `A change could not be saved${reasonOf(error)}. What is stored shows now: make the change again.`;
      if (keepsVersion) {
        this.#onChange();
        return;
      }
    }
    this.reload().catch((reason: unknown) => {
      console.error("sortpile could not load its data again.", reason);
      this.#error = `sortpile could not load its data again${reasonOf(reason)}. Reload the page to see what is stored: your last changes may not be.`;
      this.#onChange();
    });
    this.#onChange();
  }
}
