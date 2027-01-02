import type { State } from "../model/state.ts";
import type { RestorePatch } from "../ops/operation.ts";

/**
 * The records to store: by collection and id, the new value of each record added or changed, and `null`
 * for each one removed. `settings` holds only the fields that changed. It has the shape of a restore
 * patch, but with the values after a change instead of before it.
 */
export type Changes = RestorePatch;

/** Whether a write is a change of the user's, which Sync uploads (§17.3). */
export interface WriteOptions {
  /**
   * Pass `false` for fetched data, defaults filled in and device-only settings. When it is left out the
   * write counts, so that a forgotten case uploads too often rather than never.
   */
  readonly counts?: boolean;
  /**
   * Pass `true` for fetched data and for Settings outside an operation: they break no link between records,
   * and a new version would refuse what the user changes meanwhile in another tab. When it is left out the
   * data gets a new version, so that a forgotten case refuses too much rather than loses something.
   */
  readonly keepsVersion?: boolean;
}

/**
 * Names the data as one operation left it (§11.6): a random id, or a number from before there were ids.
 * Two are only ever compared.
 */
export type DataVersion = string | number;

/** The version of data that no write has given one. */
export const FIRST_VERSION: DataVersion = 0;

/** What a write did to the data's version: both are the same when it kept it. */
export interface VersionStep {
  readonly before: DataVersion;
  readonly after: DataVersion;
  /** What it raised the change count to, if it did. That tells of Settings, which keep the version. */
  readonly changeCount?: number;
}

/** How this browser and the synced copy last matched (§17.2). */
export interface SyncState {
  /** The synced copy's revision then. */
  readonly revision: string;
  /** Its id (§17.1.2), which tells it from one made after it was deleted; `null` when it had none. */
  readonly copyId: string | null;
  /** When a check last found or made the two the same. */
  readonly syncedAt: number;
  /** The change count whose data the synced copy holds. */
  readonly changeCount: number;
}

/** What tells whether this browser has changed since it last synced. */
export interface SyncPosition {
  /** How many writes have counted as a change (§17.3). It only grows. */
  readonly changeCount: number;
  /** `null` until this browser first syncs. */
  readonly sync: SyncState | null;
}

/** The stored data with its position, all read at one moment. */
export interface SyncSnapshot extends SyncPosition {
  readonly state: State;
}

/**
 * A write was refused because the data stored isn't what its records were made from: another tab has
 * changed or replaced that, or this storage's write before it wasn't stored.
 */
export class ReplacedDataError extends Error {
  constructor() {
    super("the stored data has changed");
    this.name = "ReplacedDataError";
  }
}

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
  /**
   * Stores one operation's changes, touching no other record, and raises the change count with them
   * unless `options` says otherwise. Call `load` before the first write. Resolves to what it did to the
   * data's version.
   *
   * Each write builds on the one before it, whether that is stored yet or not. It rejects with a
   * `ReplacedDataError` when the data stored is at another version than the one it builds on. So when one
   * that gives a new version isn't stored, neither are those after it, until `load`.
   */
  write(changes: Changes, options?: WriteOptions): Promise<VersionStep>;
  /**
   * Whether the data stored is what this storage's caller has, but for fetched data and other writes that
   * don't count: at the version the next write builds on, with no change counted that it doesn't know of.
   */
  isCurrent(): Promise<boolean>;
  /**
   * Says that the caller's data is about to take in the records another tab stored with `step`. Returns
   * `false`, changing nothing, when this storage isn't at the version before it, as then they don't fit, or
   * when what it loaded holds them already.
   */
  follow(step: VersionStep): boolean;
  /** Replaces all data with `state`, which has the shape of `schemaVersion`. It counts as a change. */
  replaceAll(state: State): Promise<void>;

  /** The change count and the sync state, without the data. */
  syncPosition(): Promise<SyncPosition>;
  /** The data to upload with its change count: what is stored, which another tab may have written. */
  snapshot(): Promise<SyncSnapshot>;
  /** Stores the sync state after an upload, or forgets it with `null`. */
  setSyncState(sync: SyncState | null): Promise<void>;
  /**
   * Replaces all data with the synced copy's, and stores `sync` with it. It doesn't count as a change.
   * Does nothing and returns `false` when the change count is no longer `sync.changeCount`: a change
   * was stored meanwhile, and would be lost.
   */
  replaceWithSyncedCopy(state: State, sync: SyncState): Promise<boolean>;
}
