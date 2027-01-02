import {
  collections,
  createIdGenerator,
  currentSchema,
  defaultSettings,
  FIRST_VERSION,
  migrate,
  ReplacedDataError,
  type Changes,
  type Collection,
  type DataVersion,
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
  type VersionStep,
  type WriteOptions,
} from "@sortpile/core";
import { openDB, type IDBPDatabase, type IDBPTransaction } from "idb";

export const DATABASE_NAME = "sortpile";

/**
 * The version of the database's layout (its object stores), which IndexedDB manages. It is not the
 * `schemaVersion` of the data in them: raise this only to add or remove a store or an index, or to shut out
 * tabs still running an older version of the app, which then close their connection. Version 3 (B17) did
 * that: an older tab gives the data no new version, so its changes could be overwritten unnoticed.
 */
const DATABASE_VERSION = 3;

/**
 * Single values under their own keys: `schemaVersion`, `settings`, `persisted`, the data's version
 * (`VERSION_KEY`), and for Sync `changeCount` and `syncState`. A database from before Sync has none of the
 * last three: they start at `FIRST_VERSION`, 0 and none.
 */
const META = "meta";

/** Where the data's version is. It is named after the count of downloads it once was. */
const VERSION_KEY = "replacements";

const newVersion: () => DataVersion = createIdGenerator((count) =>
  crypto.getRandomValues(new Uint8Array(count)),
);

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

async function versionOf(tx: WriteTransaction): Promise<DataVersion> {
  const stored: unknown = await tx.objectStore(META).get(VERSION_KEY);
  return (stored as DataVersion | undefined) ?? FIRST_VERSION;
}

function putVersion(tx: WriteTransaction, version: DataVersion): void {
  queue(tx.objectStore(META).put(version, VERSION_KEY));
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
  /**
   * The version that the next write builds on: the one loaded, or the last write's, stored yet or not.
   * `undefined` before the data is loaded, when a write builds on whatever is stored.
   */
  #version: DataVersion | undefined;
  /** The change count, as far as this storage knows of the changes: its own writes count from the call on. */
  #seen = 0;
  /** The change count of the data loaded, or of what this storage replaced it with. */
  #loadedCount = 0;
  /** While a Restore is under way, what its caller has until then, which it goes back to if that fails. */
  #beforeRestore: { version: DataVersion | undefined } | undefined;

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
    const [state, version, { changeCount }] = await this.#transact(
      allStores,
      (tx) => Promise.all([this.#read(tx), versionOf(tx), positionOf(tx)]),
    );
    this.#setVersion(version);
    this.#seen = this.#loadedCount = changeCount;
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
    { counts = true, keepsVersion = false }: WriteOptions = {},
  ): Promise<VersionStep> {
    const expected = this.#version;
    const { settings } = changes;
    const touched: string[] = collections.filter(
      (store) => changes[store] !== undefined,
    );
    if (touched.length === 0 && settings === undefined) {
      const before = expected ?? FIRST_VERSION;
      return { before, after: before };
    }
    const renewed = keepsVersion ? undefined : newVersion();
    // At the call, and also when this write isn't stored, so that those after it aren't either.
    if (renewed !== undefined) this.#version = renewed;
    if (counts) this.#seen++;
    const written = this.#transact([...touched, META], async (tx) => {
      for (const store of collections) {
        for (const [id, record] of Object.entries(changes[store] ?? {})) {
          if (record === null) queue(tx.objectStore(store).delete(id));
          else queue(tx.objectStore(store).put(record));
        }
      }
      const before = await versionOf(tx);
      if (expected !== undefined && expected !== before)
        throw new ReplacedDataError();
      if (renewed !== undefined) putVersion(tx, renewed);
      const changeCount = counts ? await raiseChangeCount(tx) : undefined;
      if (settings !== undefined) {
        const meta = tx.objectStore(META);
        const stored = (await meta.get("settings")) as Settings | undefined;
        queue(
          meta.put({ ...(stored ?? defaultSettings), ...settings }, "settings"),
        );
      }
      return {
        before,
        after: renewed ?? before,
        ...(changeCount !== undefined && { changeCount }),
      };
    });
    try {
      return await written;
    } catch (error) {
      if (counts) this.#seen--;
      throw error;
    }
  }

  async isCurrent(): Promise<boolean> {
    // As it is at the call: the writes before it are in by the time it reads, those after it aren't.
    const [version, seen] = [this.#version, this.#seen];
    const [stored, { changeCount }] = await this.#transact([META], (tx) =>
      Promise.all([versionOf(tx), positionOf(tx)]),
    );
    return (
      (version === stored && seen === changeCount) ||
      // It followed another tab's write meanwhile.
      (this.#version === stored && this.#seen === changeCount)
    );
  }

  /** What the caller has now. The writes called since a Restore build on that, not on what was there before it. */
  #setVersion(version: DataVersion): void {
    if (this.#beforeRestore === undefined) this.#version = version;
    else this.#beforeRestore.version = version;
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
    const before = { version: this.#version };
    this.#beforeRestore = before;
    const version = newVersion();
    // At the call, for a write made before this is stored.
    this.#version = version;
    try {
      const changeCount = await this.#transact(allStores, (tx) => {
        this.#putAll(tx, state);
        putVersion(tx, version);
        return raiseChangeCount(tx);
      });
      this.#seen = this.#loadedCount = changeCount;
    } catch (error) {
      // What the caller has is still what is stored.
      if (this.#version === version) this.#version = before.version;
      throw error;
    } finally {
      this.#beforeRestore = undefined;
    }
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
    const version = newVersion();
    const replaced = await this.#transact(allStores, async (tx) => {
      const { changeCount } = await positionOf(tx);
      if (changeCount !== sync.changeCount) return false;
      this.#putAll(tx, state);
      queue(tx.objectStore(META).put(sync, "syncState"));
      putVersion(tx, version);
      return true;
    });
    if (!replaced) return false;
    this.#setVersion(version);
    this.#seen = this.#loadedCount = sync.changeCount;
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
