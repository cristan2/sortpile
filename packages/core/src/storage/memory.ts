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
import type { Changes, Storage } from "./storage.ts";

/** In browsers and Node alike, but in neither's part of the ES library that core is typed against. */
declare const structuredClone: <T>(value: T) => T;

/** What a `MemoryStorage` keeps. Two storages given the same one see the same data, as after a reload. */
export interface MemoryDisk {
  schemaVersion: number;
  state: State;
}

/** `Storage` in memory, for tests. It copies what goes in and out, as IndexedDB does. */
export class MemoryStorage implements Storage {
  readonly #schema: Schema;
  readonly #disk: MemoryDisk;

  constructor(schema: Schema = currentSchema, disk?: MemoryDisk) {
    this.#schema = schema;
    this.#disk = disk ?? {
      schemaVersion: schema.version,
      state: emptyState(),
    };
  }

  get schemaVersion(): number {
    return this.#schema.version;
  }

  async load(): Promise<State> {
    const { schemaVersion, state } = this.#disk;
    if (schemaVersion !== this.#schema.version) {
      // The cast is needed: only the migrations know that their result has today's shape.
      this.#disk.state = migrate(state, schemaVersion, this.#schema) as State;
      this.#disk.schemaVersion = this.#schema.version;
    }
    return structuredClone(this.#disk.state);
  }

  async write(changes: Changes): Promise<void> {
    // Copied first, so that a value that can't be stored leaves everything as it was.
    const copy = structuredClone(changes);
    const next: CollectionMaps & Pick<State, "settings"> = {
      ...this.#disk.state,
      settings: { ...this.#disk.state.settings, ...copy.settings },
    };
    for (const collection of collections) applyTo(next, collection, copy);
    this.#disk.state = next;
  }

  async replaceAll(state: State): Promise<void> {
    this.#disk.state = structuredClone(state);
    this.#disk.schemaVersion = this.#schema.version;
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
