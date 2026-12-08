import type {
  ApplyResult,
  Context,
  Id,
  Operation,
  State,
  Storage,
  Theme,
} from "@sortpile/core";
import { createContext } from "svelte";
import type { Drop } from "../drag/types.ts";
import { fetchRows } from "../sources/adapters.ts";
import { Session } from "./session.ts";
import { sourcesDueForAutoRefresh } from "./sources.ts";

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
  /** The text search of the open Board (§7.5). Never stored, and cleared when another Board opens. */
  #search = $state("");

  readonly #session: Session;
  /** Whether the browser agreed to keep the data (§11.2); `undefined` before it was asked. */
  readonly persisted: () => Promise<boolean | undefined>;

  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    persisted: () => Promise<boolean | undefined>,
  ) {
    this.persisted = persisted;
    const session = new Session(state, storage, ctx, () => this.#sync());
    this.#session = session;
    this.state = $state.raw(session.state);
    this.canUndo = $state(session.canUndo);
    this.canRedo = $state(session.canRedo);
    this.error = $state(session.error);
    this.refreshing = $state.raw(session.refreshing);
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

  do(op: Operation): ApplyResult | undefined {
    return this.#session.do(op);
  }

  drop(drop: Drop): void {
    this.#session.drop(drop);
  }

  undo(): void {
    this.#session.undo();
  }

  redo(): void {
    this.#session.redo();
  }

  /** Fetches a Source again and applies what changed (§4.3). */
  refreshSource(sourceId: Id): Promise<void> {
    return this.#session.refresh(sourceId, fetchRows);
  }

  /** "Refresh all" (§4.4): every Source at once. */
  refreshAll(): Promise<void> {
    return this.#refreshEach(Object.keys(this.state.sources));
  }

  /** Refreshes the Sources with automatic refresh on that are due (§4.4). Run once, when the app opens. */
  refreshDue(now: number = Date.now()): Promise<void> {
    return this.#refreshEach(sourcesDueForAutoRefresh(this.state, now));
  }

  async #refreshEach(sourceIds: readonly Id[]): Promise<void> {
    await Promise.all(sourceIds.map((id) => this.refreshSource(id)));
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

  openPile(pileId: Id): void {
    this.#session.openPile(pileId);
  }

  setTheme(theme: Theme): void {
    this.#session.setTheme(theme);
  }

  restore(state: State): Promise<void> {
    return this.#session.restore(state);
  }

  dismissError(): void {
    this.#session.dismissError();
  }

  #sync(): void {
    const { activeBoardId } = this.#session.state.settings;
    if (activeBoardId !== this.state.settings.activeBoardId) this.clearSearch();
    this.state = this.#session.state;
    this.canUndo = this.#session.canUndo;
    this.canRedo = this.#session.canRedo;
    this.error = this.#session.error;
    this.refreshing = this.#session.refreshing;
  }
}

/** `App` provides the store; any component below it gets it with `getStore()`. */
export const [getStore, setStore] = createContext<AppStore>();
