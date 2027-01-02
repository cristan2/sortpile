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
  FIRST_VERSION,
  ReplacedDataError,
  type Changes,
  type DataVersion,
  type Storage,
  type SyncPosition,
  type SyncSnapshot,
  type SyncState,
  type VersionStep,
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
  version?: DataVersion;
}

let versions = 0;
/** Not random: every storage that can see the same disk is in this program. */
const newVersion = (): DataVersion => `version${++versions}`;

/** `Storage` in memory, for tests and for a Share link's view (SPEC §13.4). It copies what goes in and out, as IndexedDB does. */
export class MemoryStorage implements Storage {
  readonly #schema: Schema;
  readonly #disk: MemoryDisk;
  /** The version that the next write builds on. */
  #version: DataVersion;
  /** The change count, as far as this storage knows of the changes. */
  #seen: number;
  /** The change count of the data loaded, or of what this storage replaced it with. */
  #loadedCount: number;

  constructor(schema: Schema = currentSchema, disk?: MemoryDisk) {
    this.#schema = schema;
    this.#disk = disk ?? {
      schemaVersion: schema.version,
      state: emptyState(),
    };
    this.#version = this.#stored;
    this.#seen = this.#loadedCount = this.#disk.changeCount ?? 0;
  }

  get #stored(): DataVersion {
    return this.#disk.version ?? FIRST_VERSION;
  }

  get schemaVersion(): number {
    return this.#schema.version;
  }

  async load(): Promise<State> {
    this.#version = this.#stored;
    this.#seen = this.#loadedCount = this.#disk.changeCount ?? 0;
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
    { counts = true, keepsVersion = false }: WriteOptions = {},
  ): Promise<VersionStep> {
    const before = this.#version;
    if (Object.values(changes).every((records) => records === undefined))
      return { before, after: before };
    const after = keepsVersion ? before : newVersion();
    // Also when this write isn't stored, so that those after it aren't either.
    this.#version = after;
    if (before !== this.#stored) throw new ReplacedDataError();
    // Copied first, so that a value that can't be stored leaves everything as it was.
    const copy = structuredClone(changes);
    const next: CollectionMaps & Pick<State, "settings"> = {
      ...this.#disk.state,
      settings: { ...this.#disk.state.settings, ...copy.settings },
    };
    for (const collection of collections) applyTo(next, collection, copy);
    this.#disk.state = next;
    this.#disk.version = after;
    return counts
      ? { before, after, changeCount: this.#count() }
      : { before, after };
  }

  async isCurrent(): Promise<boolean> {
    return (
      this.#version === this.#stored &&
      this.#seen === (this.#disk.changeCount ?? 0)
    );
  }

  follow({ before, after, changeCount }: VersionStep): boolean {
    if (this.#version !== before) return false;
    if (changeCount !== undefined) {
      if (changeCount <= this.#loadedCount) return false;
      this.#seen++;
    }
    this.#version = after;
    return true;
  }

  async replaceAll(state: State): Promise<void> {
    this.#disk.state = structuredClone(state);
    this.#disk.schemaVersion = this.#schema.version;
    this.#version = this.#disk.version = newVersion();
    this.#seen = this.#loadedCount = this.#count();
  }

  #count(): number {
    this.#seen++;
    return (this.#disk.changeCount = (this.#disk.changeCount ?? 0) + 1);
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
    this.#version = this.#disk.version = newVersion();
    this.#seen = this.#loadedCount = sync.changeCount;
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
