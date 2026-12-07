import {
  changesOf,
  History,
  OperationError,
  type ApplyResult,
  type Changes,
  type Context,
  type Id,
  type Operation,
  type Settings,
  type State,
  type Storage,
  type Theme,
} from "@sortpile/core";
import type { Drop } from "../drag/types.ts";
import { dropOperation } from "./drops.ts";

/**
 * The running app's data: the State in a `History`, written through to `Storage` after every change
 * (§9, §11.1). It has no Svelte in it, so it is tested without a browser; `AppStore` makes it reactive.
 *
 * Writes are not awaited: `Storage` applies them in order. A failed write or an impossible operation
 * becomes `error`, a message for the user, and the rest of the app keeps going.
 */
export class Session {
  readonly #history: History;
  readonly #storage: Storage;
  readonly #onChange: () => void;
  #error: string | null = null;

  /** `state` is what `storage.load()` returned. `onChange` runs after every change to what the getters return. */
  constructor(
    state: State,
    storage: Storage,
    ctx: Context,
    onChange: () => void = () => {},
  ) {
    this.#history = new History(state, ctx);
    this.#storage = storage;
    this.#onChange = onChange;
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

  /** The latest problem to show the user, until `dismissError`. */
  get error(): string | null {
    return this.#error;
  }

  /** Applies an operation. Returns its result, or `undefined` when it was impossible (and `error` says why). */
  do(op: Operation): ApplyResult | undefined {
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

  /** Applies the operation a drag's drop makes (§8), if it makes one. */
  drop(drop: Drop): ApplyResult | undefined {
    const op = dropOperation(this.#history.state, drop);
    return op === null ? undefined : this.do(op);
  }

  undo(): void {
    this.#store(this.#history.undo());
  }

  redo(): void {
    this.#store(this.#history.redo());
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

  dismissError(): void {
    this.#error = null;
    this.#onChange();
  }

  /** Changes Settings outside the history, and stores the fields changed. Unchanged fields do nothing. */
  #setSettings(fields: Partial<Settings>): void {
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

  #store(result: ApplyResult | undefined): void {
    if (result === undefined) return;
    if (result.changed) this.#write(changesOf(result));
    this.#onChange();
  }

  #write(changes: Changes): void {
    this.#storage.write(changes).catch((error: unknown) => {
      // The screen is now ahead of what is stored, and a reload would lose the change.
      const reason = error instanceof Error ? ` (${error.message})` : "";
      this.#error = `A change could not be saved${reason}. Reloading shows what is stored.`;
      this.#onChange();
    });
  }
}
