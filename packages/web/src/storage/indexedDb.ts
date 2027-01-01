import {
  collections,
  currentSchema,
  defaultSettings,
  migrate,
  ReplacedDataError,
  type Changes,
  type Collection,
  type Id,
  type RecordOf,
  type Schema,
  type Settings,
  type State,
  type Storage,
  type StoredData,
  type SyncPosition,
  type SyncSnapshot,
  type SyncState,
  type WriteOptions,
} from "@sortpile/core";
import { openDB, type IDBPDatabase, type IDBPTransaction } from "idb";

export const DATABASE_NAME = "sortpile";

/**
 * The version of the database's layout (its object stores), which IndexedDB manages. It is not the
 * `schemaVersion` of the data in them: raise this only to add or remove a store or an index.
 */
const DATABASE_VERSION = 2;

/**
 * Single values under their own keys: `schemaVersion`, `settings`, `persisted`, and for Sync `changeCount`,
 * `syncState` and `replacements` (how many times the synced copy has replaced the data). A database from
 * before Sync has none of those three: they start at 0, none and 0.
 */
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

async function replacementsOf(tx: WriteTransaction): Promise<number> {
  const stored: unknown = await tx.objectStore(META).get("replacements");
  return (stored as number | undefined) ?? 0;
}

async function positionOf(tx: WriteTransaction): Promise<SyncPosition> {
  const meta = tx.objectStore(META);
  const [changeCount, sync] = await Promise.all([
    meta.get("changeCount") as Promise<number | undefined>,
    meta.get("syncState") as Promise<SyncState | null | undefined>,
  ]);
  return { changeCount: changeCount ?? 0, sync: sync ?? null };
}

/** In the transaction of the change it counts, so that a crash can't separate the two (§17.3). */
async function raiseChangeCount(tx: WriteTransaction): Promise<number> {
  const { changeCount } = await positionOf(tx);
  queue(tx.objectStore(META).put(changeCount + 1, "changeCount"));
  return changeCount + 1;
}

/** `Storage` on IndexedDB (§11.1). Each write is one transaction. */
export class IndexedDbStorage implements Storage {
  readonly #db: IDBPDatabase;
  readonly #schema: Schema;
  /** `replacements` when this storage loaded the data; `undefined` before it has. */
  #loaded: number | undefined;
  /** The change count as this storage knows it: at the load, with its own changes since. */
  #seen = 0;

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
        // Version 2 (B19) added `piles` to those of version 1.
        for (const store of collections)
          if (!db.objectStoreNames.contains(store))
            db.createObjectStore(store, { keyPath: "id" });
        if (oldVersion > 0) return;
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
    const { state, replacements, changeCount } = await this.#transact(
      allStores,
      async (tx) => {
        const [state, replacements, { changeCount }] = await Promise.all([
          this.#read(tx),
          replacementsOf(tx),
          positionOf(tx),
        ]);
        return { state, replacements, changeCount };
      },
    );
    this.#loaded = replacements;
    this.#seen = changeCount;
    return state;
  }

  async #read(tx: WriteTransaction): Promise<State> {
    const meta = tx.objectStore(META);
    const readAll = async <C extends Collection>(
      collection: C,
    ): Promise<Record<Id, RecordOf<C>>> => {
      const records: RecordOf<C>[] = await tx.objectStore(collection).getAll();
      return Object.fromEntries(records.map((r) => [r.id, r]));
    };
    const [version, settings, boards, lists, cards, items, sources, piles] =
      await Promise.all([
        meta.get("schemaVersion") as Promise<number | undefined>,
        meta.get("settings") as Promise<Settings | undefined>,
        readAll("boards"),
        readAll("lists"),
        readAll("cards"),
        readAll("items"),
        readAll("sources"),
        readAll("piles"),
      ]);
    if (version === undefined)
      throw new Error("The stored data has no schemaVersion.");
    const data: StoredData = {
      boards,
      lists,
      cards,
      items,
      sources,
      piles,
      settings: settings ?? defaultSettings,
    };
    // The casts are needed: only the version and the migrations say that the data has today's shape.
    if (version === this.#schema.version) return data as State;
    const migrated = migrate(data, version, this.#schema) as State;
    this.#putAll(tx, migrated);
    return migrated;
  }

  async write(
    changes: Changes,
    { counts = true }: WriteOptions = {},
  ): Promise<void> {
    const { settings } = changes;
    const touched: string[] = collections.filter(
      (store) => changes[store] !== undefined,
    );
    if (touched.length === 0 && settings === undefined) return;
    // As it is at the call: the changes were made to the data loaded by then.
    const loaded = this.#loaded;
    await this.#transact([...touched, META], async (tx) => {
      for (const store of collections) {
        for (const [id, record] of Object.entries(changes[store] ?? {})) {
          if (record === null) queue(tx.objectStore(store).delete(id));
          else queue(tx.objectStore(store).put(record));
        }
      }
      if (loaded !== undefined && loaded !== (await replacementsOf(tx)))
        throw new ReplacedDataError();
      if (counts) await raiseChangeCount(tx);
      if (settings !== undefined) {
        const meta = tx.objectStore(META);
        const stored = (await meta.get("settings")) as Settings | undefined;
        queue(
          meta.put({ ...(stored ?? defaultSettings), ...settings }, "settings"),
        );
      }
    });
    if (counts) this.#seen++;
  }

  async isCurrent(): Promise<boolean> {
    const { changeCount } = await this.syncPosition();
    return this.#seen === changeCount;
  }

  async replaceAll(state: State): Promise<void> {
    // This tab now has the latest data, even if it had not yet loaded a synced copy taken in another.
    const [replacements, changeCount] = await this.#transact(
      allStores,
      async (tx) => {
        this.#putAll(tx, state);
        const raised = await raiseChangeCount(tx);
        return [await replacementsOf(tx), raised] as const;
      },
    );
    this.#loaded = replacements;
    this.#seen = changeCount;
  }

  async syncPosition(): Promise<SyncPosition> {
    return this.#transact([META], positionOf);
  }

  async snapshot(): Promise<SyncSnapshot> {
    return this.#transact(allStores, async (tx) => ({
      state: await this.#read(tx),
      ...(await positionOf(tx)),
    }));
  }

  async setSyncState(sync: SyncState | null): Promise<void> {
    await this.#transact([META], async (tx) => {
      queue(tx.objectStore(META).put(sync, "syncState"));
    });
  }

  async replaceWithSyncedCopy(state: State, sync: SyncState): Promise<boolean> {
    const replacements = await this.#transact(allStores, async (tx) => {
      const { changeCount } = await positionOf(tx);
      if (changeCount !== sync.changeCount) return undefined;
      const next = (await replacementsOf(tx)) + 1;
      this.#putAll(tx, state);
      const meta = tx.objectStore(META);
      queue(meta.put(sync, "syncState"));
      queue(meta.put(next, "replacements"));
      return next;
    });
    if (replacements === undefined) return false;
    this.#loaded = replacements;
    this.#seen = sync.changeCount;
    return true;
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
