import {
  collections,
  emptyState,
  type Collection,
  type CollectionMaps,
  type RecordOf,
  type State,
} from "../model/state.ts";
import type { Id } from "../model/types.ts";
import { currentSchema, migrate, type Schema } from "./schema.ts";
import {
  ReplacedDataError,
  type Changes,
  type Storage,
  type SyncPosition,
  type SyncSnapshot,
  type SyncState,
  type WriteOptions,
} from "./storage.ts";

/** In browsers and Node alike, but in neither's part of the ES library that core is typed against. */
declare const structuredClone: <T>(value: T) => T;

/** What a `MemoryStorage` keeps. Two storages given the same one see the same data, as after a reload. */
export interface MemoryDisk {
  schemaVersion: number;
  state: State;
  changeCount?: number;
  sync?: SyncState | null;
  /** How many times the synced copy has replaced the data. */
  replacements?: number;
}

/** `Storage` in memory, for tests and for a Share link's view (SPEC §13.4). It copies what goes in and out, as IndexedDB does. */
export class MemoryStorage implements Storage {
  readonly #schema: Schema;
  readonly #disk: MemoryDisk;
  /** The disk's `replacements` when this storage loaded the data. */
  #loaded: number;
  /** The disk's change count as this storage knows it: at the load, with its own changes since. */
  #seen: number;

  constructor(schema: Schema = currentSchema, disk?: MemoryDisk) {
    this.#schema = schema;
    this.#disk = disk ?? {
      schemaVersion: schema.version,
      state: emptyState(),
    };
    this.#loaded = this.#disk.replacements ?? 0;
    this.#seen = this.#disk.changeCount ?? 0;
  }

  get schemaVersion(): number {
    return this.#schema.version;
  }

  async load(): Promise<State> {
    this.#loaded = this.#disk.replacements ?? 0;
    this.#seen = this.#disk.changeCount ?? 0;
    return this.#read();
  }

  #read(): State {
    const { schemaVersion, state } = this.#disk;
    if (schemaVersion !== this.#schema.version) {
      // The cast is needed: only the migrations know that their result has today's shape.
      this.#disk.state = migrate(state, schemaVersion, this.#schema) as State;
      this.#disk.schemaVersion = this.#schema.version;
    }
    return structuredClone(this.#disk.state);
  }

  async write(
    changes: Changes,
    { counts = true }: WriteOptions = {},
  ): Promise<void> {
    if (this.#loaded !== (this.#disk.replacements ?? 0))
      throw new ReplacedDataError();
    if (Object.values(changes).every((records) => records === undefined))
      return;
    // Copied first, so that a value that can't be stored leaves everything as it was.
    const copy = structuredClone(changes);
    const next: CollectionMaps & Pick<State, "settings"> = {
      ...this.#disk.state,
      settings: { ...this.#disk.state.settings, ...copy.settings },
    };
    for (const collection of collections) applyTo(next, collection, copy);
    this.#disk.state = next;
    if (counts) this.#count();
  }

  async isCurrent(): Promise<boolean> {
    return this.#seen === (this.#disk.changeCount ?? 0);
  }

  async replaceAll(state: State): Promise<void> {
    this.#disk.state = structuredClone(state);
    this.#disk.schemaVersion = this.#schema.version;
    this.#loaded = this.#disk.replacements ?? 0;
    this.#count();
    this.#seen = this.#disk.changeCount ?? 0;
  }

  #count(): void {
    this.#disk.changeCount = (this.#disk.changeCount ?? 0) + 1;
    this.#seen++;
  }

  async syncPosition(): Promise<SyncPosition> {
    const { changeCount = 0, sync = null } = this.#disk;
    return { changeCount, sync };
  }

  async snapshot(): Promise<SyncSnapshot> {
    const { changeCount = 0, sync = null } = this.#disk;
    return { state: this.#read(), changeCount, sync };
  }

  async setSyncState(sync: SyncState | null): Promise<void> {
    this.#disk.sync = sync;
  }

  async replaceWithSyncedCopy(state: State, sync: SyncState): Promise<boolean> {
    if ((this.#disk.changeCount ?? 0) !== sync.changeCount) return false;
    this.#disk.state = structuredClone(state);
    this.#disk.schemaVersion = this.#schema.version;
    this.#disk.sync = sync;
    this.#disk.replacements = (this.#disk.replacements ?? 0) + 1;
    this.#loaded = this.#disk.replacements;
    this.#seen = sync.changeCount;
    return true;
  }
}

function applyTo<C extends Collection>(
  maps: CollectionMaps<C>,
  collection: C,
  changes: Changes,
): void {
  const changed = changes[collection];
  if (changed === undefined) return;
  const records: Record<Id, RecordOf<C>> = { ...maps[collection] };
  for (const [id, record] of Object.entries(changed)) {
    if (record === null) delete records[id];
    else records[id] = record;
  }
  maps[collection] = records;
}
