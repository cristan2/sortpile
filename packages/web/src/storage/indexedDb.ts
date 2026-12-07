import {
  collections,
  currentSchema,
  defaultSettings,
  migrate,
  type Changes,
  type Collection,
  type Id,
  type RecordOf,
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

/** Single values under their own keys: `schemaVersion`, `settings`, `persisted`. */
const META = "meta";

/** One object store per record type, keyed by id, and `meta`. */
const allStores: string[] = [...collections, META];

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
        for (const store of collections)
          db.createObjectStore(store, { keyPath: "id" });
        db.createObjectStore(META);
        // A new database holds data of the current shape.
        queue(
          transaction.objectStore(META).put(schema.version, "schemaVersion"),
        );
      },
      blocked() {
        console.warn(
          "Waiting for other tabs of sortpile to close the database.",
        );
      },
      // A newer version of the app, in another tab, is waiting to upgrade: let it.
      blocking() {
        db.close();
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

  /**
   * Reads, and migrates when needed, in one transaction, so no write can come in between.
   * Every database gets its `schemaVersion` when it is created, so one without it is corrupt:
   * `load` rejects and leaves the data as it is.
   */
  async load(): Promise<State> {
    return this.#transact(allStores, async (tx) => {
      const meta = tx.objectStore(META);
      const readAll = async <C extends Collection>(
        collection: C,
      ): Promise<Record<Id, RecordOf<C>>> => {
        const records: RecordOf<C>[] = await tx
          .objectStore(collection)
          .getAll();
        return Object.fromEntries(records.map((r) => [r.id, r]));
      };
      const [version, settings, boards, lists, cards, items, sources] =
        await Promise.all([
          meta.get("schemaVersion") as Promise<number | undefined>,
          meta.get("settings") as Promise<Settings | undefined>,
          readAll("boards"),
          readAll("lists"),
          readAll("cards"),
          readAll("items"),
          readAll("sources"),
        ]);
      if (version === undefined)
        throw new Error("The stored data has no schemaVersion.");
      const data: StoredData = {
        boards,
        lists,
        cards,
        items,
        sources,
        settings: settings ?? defaultSettings,
      };
      // The casts are needed: only the version and the migrations say that the data has today's shape.
      if (version === this.#schema.version) return data as State;
      const migrated = migrate(data, version, this.#schema) as State;
      this.#putAll(tx, migrated);
      return migrated;
    });
  }

  async write(changes: Changes): Promise<void> {
    const { settings } = changes;
    const touched: string[] = collections.filter(
      (store) => changes[store] !== undefined,
    );
    if (settings !== undefined) touched.push(META);
    if (touched.length === 0) return;
    await this.#transact(touched, async (tx) => {
      for (const store of collections) {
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
    for (const name of collections) {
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
  async #transact<T>(
    stores: string[],
    work: (tx: WriteTransaction) => Promise<T>,
  ): Promise<T> {
    const tx = this.#db.transaction(stores, "readwrite");
    const done = tx.done;
    done.catch(() => {});
    let result: T;
    try {
      result = await work(tx);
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
    return result;
  }
}
