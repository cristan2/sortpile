import {
  currentSchema,
  defaultSettings,
  migrate,
  type Changes,
  type Schema,
  type Settings,
  type State,
  type Storage,
  type StoredData,
} from "@sortpile/core";
import { openDB, type IDBPDatabase, type IDBPTransaction } from "idb";

export const DATABASE_NAME = "sortpile";

/**
 * The version of the database's layout (its object stores), which IndexedDB manages. It is not the
 * `schemaVersion` of the data in them: raise this only to add or remove a store or an index.
 */
const DATABASE_VERSION = 1;

/** One object store per record type, keyed by id. */
const recordStores = ["boards", "lists", "cards", "items", "sources"] as const;

/** Single values under their own keys: `schemaVersion`, `settings`, `persisted`. */
const META = "meta";

const allStores = [...recordStores, META];

type WriteTransaction = IDBPTransaction<unknown, string[], "readwrite">;

/**
 * Leaves a request of a transaction unawaited. Its failure aborts the transaction, which `done` reports,
 * so the request's own rejection is dropped here.
 */
function queue(request: Promise<unknown>): void {
  request.catch(() => {});
}

/** `Storage` on IndexedDB (§11.1). Each write is one transaction. */
export class IndexedDbStorage implements Storage {
  readonly #db: IDBPDatabase;
  readonly #schema: Schema;

  private constructor(db: IDBPDatabase, schema: Schema) {
    this.#db = db;
    this.#schema = schema;
  }

  static async open(
    name: string = DATABASE_NAME,
    schema: Schema = currentSchema,
  ): Promise<IndexedDbStorage> {
    const db = await openDB(name, DATABASE_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (oldVersion > 0) return;
        for (const store of recordStores)
          db.createObjectStore(store, { keyPath: "id" });
        db.createObjectStore(META);
        // A new database holds data of the current shape.
        void transaction.objectStore(META).put(schema.version, "schemaVersion");
      },
    });
    return new IndexedDbStorage(db, schema);
  }

  get schemaVersion(): number {
    return this.#schema.version;
  }

  close(): void {
    this.#db.close();
  }

  /** Reads, and migrates when needed, in one transaction, so no write can come in between. */
  async load(): Promise<State> {
    let state: State | undefined;
    await this.#transact(allStores, async (tx) => {
      const meta = tx.objectStore(META);
      const [version, settings, ...records] = await Promise.all([
        meta.get("schemaVersion") as Promise<number>,
        meta.get("settings") as Promise<Settings | undefined>,
        ...recordStores.map(
          (store) =>
            tx.objectStore(store).getAll() as Promise<{ id: string }[]>,
        ),
      ]);
      let data = {
        ...Object.fromEntries(
          recordStores.map((store, i) => [
            store,
            Object.fromEntries(records[i]!.map((r) => [r.id, r])),
          ]),
        ),
        settings: settings ?? defaultSettings,
      } as unknown as StoredData;
      if (version !== this.#schema.version) {
        data = migrate(data, version, this.#schema);
        this.#putAll(tx, data as State);
      }
      state = data as State;
    });
    return state!;
  }

  async write(changes: Changes): Promise<void> {
    const { settings } = changes;
    const touched: string[] = recordStores.filter(
      (store) => changes[store] !== undefined,
    );
    if (settings !== undefined) touched.push(META);
    if (touched.length === 0) return;
    await this.#transact(touched, async (tx) => {
      for (const store of recordStores) {
        for (const [id, record] of Object.entries(changes[store] ?? {})) {
          if (record === null) queue(tx.objectStore(store).delete(id));
          else queue(tx.objectStore(store).put(record));
        }
      }
      if (settings !== undefined) {
        const meta = tx.objectStore(META);
        const stored = (await meta.get("settings")) as Settings | undefined;
        queue(
          meta.put({ ...(stored ?? defaultSettings), ...settings }, "settings"),
        );
      }
    });
  }

  async replaceAll(state: State): Promise<void> {
    await this.#transact(allStores, async (tx) => this.#putAll(tx, state));
  }

  /** Whether the browser agreed to keep the data (§11.2); `undefined` before it was asked. */
  async persisted(): Promise<boolean | undefined> {
    return (await this.#db.get(META, "persisted")) as boolean | undefined;
  }

  async setPersisted(persisted: boolean): Promise<void> {
    await this.#db.put(META, persisted, "persisted");
  }

  /** Replaces every record, the Settings and the `schemaVersion`. `persisted` is the browser's, and stays. */
  #putAll(tx: WriteTransaction, state: State): void {
    for (const name of recordStores) {
      const store = tx.objectStore(name);
      queue(store.clear());
      for (const record of Object.values(state[name])) queue(store.put(record));
    }
    const meta = tx.objectStore(META);
    queue(meta.put(state.settings, "settings"));
    queue(meta.put(this.#schema.version, "schemaVersion"));
  }

  /**
   * Runs `work` in one transaction and waits for the commit. When anything fails, nothing is stored.
   * `work` is called at once, so transactions run in the order of the calls.
   */
  async #transact(
    stores: string[],
    work: (tx: WriteTransaction) => Promise<void>,
  ): Promise<void> {
    const tx = this.#db.transaction(stores, "readwrite");
    const done = tx.done;
    done.catch(() => {});
    try {
      await work(tx);
    } catch (error) {
      // A request that throws at once (an uncloneable value) leaves the transaction open.
      try {
        tx.abort();
      } catch {
        // It has already aborted.
      }
      throw error;
    }
    await done;
  }
}
