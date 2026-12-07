import { emptyState, type State } from "../model/state.ts";
import type { Id } from "../model/types.ts";
import { collections } from "./changes.ts";
import { currentSchema, migrate, type Schema } from "./schema.ts";
import type { Changes, Storage } from "./storage.ts";

/** What a `MemoryStorage` keeps. Two storages given the same one see the same data, as after a reload. */
export interface MemoryDisk {
  schemaVersion: number;
  state: State;
}

/** `Storage` in memory, for tests. It keeps the records it is given without copying them. */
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
      this.#disk.state = migrate(state, schemaVersion, this.#schema) as State;
      this.#disk.schemaVersion = this.#schema.version;
    }
    return this.#disk.state;
  }

  async write(changes: Changes): Promise<void> {
    const next: Record<string, unknown> = { ...this.#disk.state };
    for (const collection of collections) {
      const changed = changes[collection];
      if (changed === undefined) continue;
      const records: Record<Id, unknown> = { ...this.#disk.state[collection] };
      for (const [id, record] of Object.entries(changed)) {
        if (record === null) delete records[id];
        else records[id] = record;
      }
      next[collection] = records;
    }
    next["settings"] = { ...this.#disk.state.settings, ...changes.settings };
    this.#disk.state = next as unknown as State;
  }

  async replaceAll(state: State): Promise<void> {
    this.#disk.state = state;
    this.#disk.schemaVersion = this.#schema.version;
  }
}
