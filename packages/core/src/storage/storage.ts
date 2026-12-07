import type { State } from "../model/state.ts";
import type { RestorePatch } from "../ops/operation.ts";

/**
 * The records to store: by collection and id, the new value of each record added or changed, and `null`
 * for each one removed. `settings` holds only the fields that changed. It has the shape of a restore
 * patch, but with the values after a change instead of before it.
 */
export type Changes = RestorePatch;

/**
 * Where user data is kept (§11.1, ADR 0002). Calls take effect in the order they are made, so a caller
 * need not await one write before making the next. A write or replace that rejects stores nothing of it.
 */
export interface Storage {
  /** The version of the data's shape that this storage reads and writes (§11.3). */
  readonly schemaVersion: number;
  /**
   * All stored data, migrated first when it is older than `schemaVersion`; an empty State on first run.
   * Rejects with a `NewerSchemaError` when the data is newer, leaving it as it is.
   */
  load(): Promise<State>;
  /** Stores one operation's changes, touching no other record. Call `load` before the first write. */
  write(changes: Changes): Promise<void>;
  /** Replaces all data with `state`, which has the shape of `schemaVersion`. */
  replaceAll(state: State): Promise<void>;
}
