import {
  changesOf,
  History,
  OperationError,
  type ApplyResult,
  type Changes,
  type Context,
  type FetchedPreview,
  type Id,
  type Item,
  type Operation,
  type Settings,
  type Source,
  type SourceRow,
  type State,
  type Storage,
  type Theme,
} from "@sortpile/core";
import type { Drop } from "../drag/types.ts";
import { reasonOf } from "../errors.ts";
import {
  carriedPreviews,
  itemsWithNewMetadataUrl,
  itemsWithPreviews,
} from "../previews/items.ts";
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
  #error: string | null = null;
  /** The Sources whose fetch is under way. */
  #refreshing = new Set<Id>();

  /**
   * `state` is what `storage.load()` returned. `onChange` runs after every change to what the getters
   * return. `wantPreviews` is given the Items that may need a preview fetched (§5.1): the Items a change
   * added or gave another Metadata URL, and a Source's Items after its refresh (§4.3).
   */
  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    onChange: () => void = () => {},
    wantPreviews: (itemIds: readonly Id[]) => void = () => {},
  ) {
    this.#history = new History(state, ctx);
    this.#ctx = ctx;
    this.#storage = storage;
    this.#onChange = onChange;
    this.#wantPreviews = wantPreviews;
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
   * Refreshes a Source (§4.3): fetches its rows with `fetch`, then applies the `refreshSource`
   * operation. The fetch itself is not an operation (§9.2): a failure only stores the error on the
   * Source (§4.7), and its Pile stays as it was. A Source already being fetched, or deleted while its
   * fetch ran, is left alone.
   */
  async refresh(
    sourceId: Id,
    fetch: (source: Source) => Promise<SourceRow[]>,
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
    try {
      rows = await fetch(source);
    } catch (error) {
      this.#setRefreshing(sourceId, false);
      const message =
        error instanceof Error && error.message !== ""
          ? error.message
          : "The Source could not be fetched. Try again later.";
      this.#setSourceError(sourceId, message);
      return;
    }
    this.#setRefreshing(sourceId, false);
    if (this.state.sources[sourceId] === undefined) return;
    this.do({ kind: "refreshSource", sourceId, rows });
    // Previews older than the cache age are fetched again too (§4.3).
    const refreshed = this.state.sources[sourceId];
    if (refreshed !== undefined) this.#wantPreviews(refreshed.itemIds);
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
    if (itemIds.length > 0) this.#wantPreviews(itemIds);
  }

  /**
   * Stores fetched previews, keyed by Metadata URL, on the Items they belong to. Fetched data is not an
   * operation (§9.2), so this isn't undone.
   */
  setPreviews(previews: ReadonlyMap<string, FetchedPreview>): void {
    if (this.#restoring) return;
    const items = itemsWithPreviews(this.#history.state, previews);
    if (Object.keys(items).length === 0) return;
    this.#replaceItems(items);
    this.#write({ items });
    this.#onChange();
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

  /** Opens a Pile in the Piles panel, which shows one at a time (§7.2). */
  openPile(openPileId: Id): void {
    this.#setSettings({ openPileId });
  }

  setTheme(theme: Theme): void {
    this.#setSettings({ theme });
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
   * Writes an operation's changes. After an undo or a redo, given the State `before` it, the previews it
   * would take away are kept (§9.2: fetches are not operations).
   */
  #store(result: ApplyResult | undefined, before?: State): void {
    if (result === undefined) return;
    if (result.changed) {
      const changes = changesOf(result);
      const touched = Object.keys(result.inverse.patch.items ?? {});
      const carried: Record<Id, Item> =
        before === undefined
          ? {}
          : carriedPreviews(before, result.state, touched);
      if (Object.keys(carried).length === 0) this.#write(changes);
      else {
        this.#replaceItems(carried);
        this.#write({ ...changes, items: { ...changes.items, ...carried } });
      }
      const wanted = itemsWithNewMetadataUrl(result);
      if (wanted.length > 0) this.#wantPreviews(wanted);
    }
    this.#onChange();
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
