import type { Context } from "../model/ids.ts";
import type { State } from "../model/state.ts";
import { apply, type ApplyResult } from "./apply.ts";
import type { Operation, RestoreOperation } from "./operation.ts";

/** How many operations a session can undo (§9.2). */
export const HISTORY_LIMIT = 200;

/**
 * The current State and the undo/redo history of this session (§9). It lives in memory only: a reload,
 * or loading other data (a Backup restore), starts a new History.
 *
 * `do`, `undo` and `redo` all run `apply` and return its result, so a caller handles them the same way,
 * storage writes included.
 */
export class History {
  #state: State;
  readonly #ctx: Context;
  readonly #limit: number;
  /** The inverses of the operations done, the latest last. */
  #undo: RestoreOperation[] = [];
  /** The inverses of the operations undone, the latest last. */
  #redo: RestoreOperation[] = [];

  constructor(state: State, ctx: Context, limit: number = HISTORY_LIMIT) {
    this.#state = state;
    this.#ctx = ctx;
    this.#limit = limit;
  }

  get state(): State {
    return this.#state;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  /**
   * Applies an operation and records it. One that changes nothing is not recorded and keeps the redo
   * stack. One that is impossible throws, as `apply` does, and changes nothing here either.
   */
  do(op: Operation): ApplyResult {
    const result = this.#apply(op);
    if (result.changed) {
      this.#undo.push(result.inverse);
      if (this.#undo.length > this.#limit) this.#undo.shift();
      this.#redo = [];
    }
    return result;
  }

  /** Undoes the latest operation, or returns `undefined` when there is nothing to undo. */
  undo(): ApplyResult | undefined {
    return this.#step(this.#undo, this.#redo);
  }

  /** Redoes the latest undone operation, or returns `undefined` when there is nothing to redo. */
  redo(): ApplyResult | undefined {
    return this.#step(this.#redo, this.#undo);
  }

  /**
   * Takes a State changed by something that isn't an operation (a fetch, UI state such as the open
   * Pile or the active Board). The history is kept. Undo and redo put whole records back, so they also
   * revert such a change to a record their operation touched; of the Settings, only the fields their
   * operation changed.
   */
  replaceState(state: State): void {
    this.#state = state;
  }

  #apply(op: Operation): ApplyResult {
    const result = apply(this.#state, op, this.#ctx);
    this.#state = result.state;
    return result;
  }

  #step(
    from: RestoreOperation[],
    to: RestoreOperation[],
  ): ApplyResult | undefined {
    // An entry that no longer changes anything is dropped, and the one before it is taken instead.
    for (let op = from.at(-1); op !== undefined; op = from.at(-1)) {
      const result = this.#apply(op);
      from.pop();
      if (!result.changed) continue;
      to.push(result.inverse);
      return result;
    }
    return undefined;
  }
}
