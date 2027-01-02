import "fake-indexeddb/auto";
import {
  apply,
  changesOf,
  currentSchema,
  emptyState,
  MemoryStorage,
  NewerSchemaError,
  ReplacedDataError,
  sequentialIds,
  type Context,
  type Operation,
  type Schema,
  type State,
  type SyncState,
  type Storage,
} from "@sortpile/core";
import { openDB } from "idb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexedDbStorage } from "./indexedDb.ts";
import { requestPersistence } from "./persistence.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

/** A new, empty store of data. Each call of the result opens it again, as a reload does. */
type Backend = () => (schema?: Schema) => Promise<Storage>;

let databases = 0;
const newDatabase = () => `test${++databases}`;

const backends: [string, Backend][] = [
  [
    "MemoryStorage",
    () => {
      let disk: ConstructorParameters<typeof MemoryStorage>[1];
      return async (schema = currentSchema) => {
        disk ??= { schemaVersion: schema.version, state: emptyState() };
        return new MemoryStorage(schema, disk);
      };
    },
  ],
  [
    "IndexedDbStorage",
    () => {
      const name = newDatabase();
      return (schema) => IndexedDbStorage.open(name, schema);
    },
  ],
];

/** Applies operations one by one, writing each one's changes, as the app does. */
function session(storage: Storage, state: State = emptyState()) {
  const writes: Promise<unknown>[] = [];
  return {
    get state() {
      return state;
    },
    run(op: Operation) {
      const result = apply(state, op, ctx);
      state = result.state;
      writes.push(storage.write(changesOf(result)));
      return result;
    },
    flush: () => Promise.all(writes),
  };
}

/** A Board with a List holding two Cards. */
function fill(s: ReturnType<typeof session>) {
  const boardId = s.run({ kind: "createBoard", name: "Games" }).createdIds[0]!;
  const listId = s.run({ kind: "addList", boardId, title: "Next" })
    .createdIds[0]!;
  s.run({ kind: "addItemsFromLines", text: "Hades\nCeleste", listId });
  return { boardId, listId };
}

describe.each(backends)("%s", (_name, backend) => {
  it("loads an empty State on first run", async () => {
    const storage = await backend()();
    expect(await storage.load()).toEqual(emptyState());
    expect(storage.schemaVersion).toBe(currentSchema.version);
  });

  it("keeps every operation's changes, in order, across a reload", async () => {
    const open = backend();
    const s = session(await open());
    const { boardId, listId } = fill(s);
    const cardId = s.state.lists[listId]!.cardIds[0]!;
    s.run({ kind: "editCard", cardId, note: "soon" });
    s.run({ kind: "deleteCard", cardId });
    const deleted = s.run({ kind: "deleteBoard", boardId });
    s.run(deleted.inverse);
    // Not awaited one by one: writes apply in call order.
    await s.flush();

    expect(await (await open()).load()).toEqual(s.state);
  });

  it("changes only the Settings fields written", async () => {
    const storage = await backend()();
    await storage.write({ settings: { theme: "dark" } });
    await storage.write({ settings: { pilesPanelOpen: false } });
    expect((await storage.load()).settings).toEqual({
      ...emptyState().settings,
      theme: "dark",
      pilesPanelOpen: false,
    });
  });

  it("tells when another tab has changed the data, until it is loaded again", async () => {
    const open = backend();
    const other = await open();
    await other.load();
    const own = await open();
    await own.load();
    const s = session(own);
    fill(s);
    await s.flush();
    expect(await own.isCurrent()).toBe(true);
    expect(await other.isCurrent()).toBe(false);
    await other.load();
    expect(await other.isCurrent()).toBe(true);
    await other.write(
      { settings: { theme: "dark" } },
      { counts: false, keepsVersion: true },
    );
    expect(await own.isCurrent()).toBe(true);
    // Settings that count: nothing refuses this tab's writes, but it has to hear of them.
    const step = await other.write(
      { settings: { pileSorts: {} } },
      { keepsVersion: true },
    );
    expect(await own.isCurrent()).toBe(false);
    expect(own.follow(step)).toBe(true);
    expect(await own.isCurrent()).toBe(true);
    // An automatic refresh: it isn't the user's change, but Lists and Piles hold on to its records.
    await other.write({ settings: { boardOrder: [] } }, { counts: false });
    expect(await own.isCurrent()).toBe(false);
    await own.load();
    await other.replaceAll(s.state);
    expect(await other.isCurrent()).toBe(true);
    expect(await own.isCurrent()).toBe(false);
  });

  it("refuses a write made from old data, and those that build on it, until the data is loaded", async () => {
    const open = backend();
    const [own, other] = [await open(), await open()];
    await own.load();
    await other.load();
    const { before, after } = await own.write({ settings: { boardOrder: [] } });
    expect(after).not.toBe(before);

    const refused = [
      other.write({ settings: { theme: "light" } }),
      other.write({ settings: { theme: "dark" } }),
      other.write({ settings: { theme: "dark" } }, { keepsVersion: true }),
    ];
    for (const write of refused)
      await expect(write).rejects.toThrow(ReplacedDataError);
    expect((await other.snapshot()).state).toEqual(emptyState());
    await other.load();
    expect(
      await other.write(
        { settings: { theme: "dark" } },
        { keepsVersion: true },
      ),
    ).toEqual({ before: after, after, changeCount: 2 });
    await own.write({ settings: { pileSorts: {} } });
  });

  it("follows another tab's write, but only from the version before it", async () => {
    const open = backend();
    const [own, other] = [await open(), await open()];
    await own.load();
    await other.load();
    const first = await own.write({ settings: { theme: "dark" } });
    const second = await own.write({ settings: { theme: "light" } });
    expect(other.follow(second)).toBe(false);
    expect(await other.isCurrent()).toBe(false);
    expect(other.follow(first)).toBe(true);
    expect(other.follow(second)).toBe(true);
    expect(await other.isCurrent()).toBe(true);
    await other.write({ settings: { theme: "dark" } });
  });

  it("goes on from the data it has when a Restore can't be stored", async () => {
    const storage = await backend()();
    await storage.load();
    const bad = { id: "bad", name: () => "" } as never;
    await expect(
      storage.replaceAll({ ...emptyState(), boards: { bad } }),
    ).rejects.toThrow();
    await storage.write({ settings: { theme: "dark" } });
    expect((await storage.load()).settings.theme).toBe("dark");
  });

  it("stores nothing of a write that fails", async () => {
    const storage = await backend()();
    const s = session(storage);
    const { boardId } = fill(s);
    await s.flush();
    const board = s.state.boards[boardId]!;

    await expect(
      storage.write({
        boards: {
          [boardId]: { ...board, name: "Changed" },
          bad: { ...board, id: "bad", name: (() => "") as never },
        },
      }),
    ).rejects.toThrow();
    expect(await storage.load()).toEqual(s.state);
  });

  it("replaces all data", async () => {
    const open = backend();
    const old = session(await open());
    fill(old);
    await old.flush();
    const other = session(new MemoryStorage());
    other.run({ kind: "createBoard", name: "Films" });

    await (await open()).replaceAll(other.state);

    expect(await (await open()).load()).toEqual(other.state);
  });

  const renaming: Schema = {
    version: currentSchema.version + 1,
    migrations: [
      {
        from: currentSchema.version,
        to: currentSchema.version + 1,
        migrate: (data) => ({
          ...data,
          boards: Object.fromEntries(
            Object.entries(data.boards).map(([id, board]) => [
              id,
              { ...board, name: `${(board as { name: string }).name}!` },
            ]),
          ),
        }),
      },
    ],
  };

  it("migrates older data on load, once", async () => {
    const open = backend();
    const s = session(await open());
    const { boardId } = fill(s);
    await s.flush();

    const upgraded = await (await open(renaming)).load();
    expect(upgraded.boards[boardId]!.name).toBe("Games!");
    expect(await (await open(renaming)).load()).toEqual(upgraded);
  });

  it("refuses newer data and leaves it as it is", async () => {
    const open = backend();
    const newer = await open(renaming);
    const s = session(newer);
    fill(s);
    await s.flush();

    await expect((await open()).load()).rejects.toThrow(NewerSchemaError);
    expect(await newer.load()).toEqual(s.state);
  });
});

const syncState = (changeCount: number): SyncState => ({
  revision: "r1",
  copyId: "copy",
  syncedAt: 1,
  changeCount,
});

describe.each(backends)("%s, for Sync", (_name, backend) => {
  const board = (name: string) => {
    const s = session(new MemoryStorage());
    s.run({ kind: "createBoard", name });
    return s.state;
  };

  it("counts the writes that are changes, across a reload", async () => {
    const open = backend();
    const storage = await open();
    expect(await storage.syncPosition()).toEqual({
      changeCount: 0,
      sync: null,
    });
    // A caller that says nothing counts.
    await storage.write({ settings: { pileSorts: {} } });
    await storage.write({ settings: { theme: "dark" } }, { counts: false });
    await storage.write({});
    expect((await storage.syncPosition()).changeCount).toBe(1);
    await storage.replaceAll(board("Films"));
    expect((await (await open()).syncPosition()).changeCount).toBe(2);
  });

  it("raises no count for a write that fails", async () => {
    const storage = await backend()();
    await expect(
      storage.write({
        boards: { bad: { id: "bad", name: () => "" } as never },
      }),
    ).rejects.toThrow();
    expect((await storage.syncPosition()).changeCount).toBe(0);
  });

  it("reads the data, the count and the sync state together, and keeps them out of the State", async () => {
    const open = backend();
    const storage = await open();
    const s = session(storage);
    fill(s);
    await s.flush();
    await storage.setSyncState(syncState(2));
    expect(await (await open()).snapshot()).toEqual({
      state: s.state,
      changeCount: 3,
      sync: syncState(2),
    });
    expect(await storage.load()).toEqual(s.state);
    await storage.setSyncState(null);
    expect((await storage.syncPosition()).sync).toBeNull();
  });

  it("takes the synced copy only while the change count is the expected one", async () => {
    const open = backend();
    const storage = await open();
    const s = session(storage);
    fill(s);
    await s.flush();
    const copy = board("Films");

    expect(await storage.replaceWithSyncedCopy(copy, syncState(2))).toBe(false);
    expect(await storage.snapshot()).toEqual({
      state: s.state,
      changeCount: 3,
      sync: null,
    });

    const sync = syncState(3);
    expect(await storage.replaceWithSyncedCopy(copy, sync)).toBe(true);
    expect(await (await open()).snapshot()).toEqual({
      state: copy,
      changeCount: 3,
      sync,
    });
  });

  it("refuses the writes of a tab that has not loaded the synced copy yet", async () => {
    const open = backend();
    const [one, other] = [await open(), await open()];
    await one.load();
    await other.load();
    const copy = board("Films");
    await one.replaceWithSyncedCopy(copy, syncState(0));

    await expect(other.write({ settings: { boardOrder: [] } })).rejects.toThrow(
      ReplacedDataError,
    );
    expect(await one.snapshot()).toMatchObject({ state: copy, changeCount: 0 });
    // The tab that took it goes on, and so does the other once it has loaded it.
    await one.write({ settings: { theme: "dark" } });
    await other.load();
    await other.write({ settings: { theme: "light" } });
    expect((await one.syncPosition()).changeCount).toBe(2);
  });

  it("takes the writes that follow a Restore in a tab that had not loaded the synced copy", async () => {
    const open = backend();
    const [one, other] = [await open(), await open()];
    await one.load();
    await other.load();
    await one.replaceWithSyncedCopy(board("Films"), syncState(0));
    await other.replaceAll(board("Books"));
    await other.write({ settings: { theme: "dark" } });
    const { state, changeCount } = await other.snapshot();
    expect(Object.values(state.boards).map((b) => b.name)).toEqual(["Books"]);
    expect(changeCount).toBe(2);
  });
});

describe("IndexedDbStorage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("goes on from what it loaded when a Restore under way meanwhile fails", async () => {
    const name = newDatabase();
    const own = await IndexedDbStorage.open(name);
    const other = await IndexedDbStorage.open(name);
    await own.load();
    await other.load();
    await own.write({ settings: { boardOrder: [] } });
    const begun = vi.spyOn(IDBDatabase.prototype, "transaction");
    const loading = other.load();
    const restoring = other.replaceAll(emptyState());
    const failed = expect(restoring).rejects.toThrow();
    await loading;
    // As when the disk turns out to be full once all is written.
    (begun.mock.results[1]!.value as IDBTransaction).abort();
    await failed;
    await other.write({ settings: { boardOrder: [] } });
  });

  it("goes on from a Restore made while a synced copy was being stored", async () => {
    const storage = await IndexedDbStorage.open(newDatabase());
    await storage.load();
    const taking = storage.replaceWithSyncedCopy(emptyState(), syncState(0));
    const restoring = storage.replaceAll(emptyState());
    expect(await taking).toBe(true);
    await restoring;
    await storage.write({ settings: { boardOrder: [] } });
  });

  it("touches only the records of the operation written", async () => {
    const storage = await IndexedDbStorage.open(newDatabase());
    const s = session(storage);
    const { listId } = fill(s);
    await s.flush();
    const [cardId] = s.state.lists[listId]!.cardIds;

    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    const remove = vi.spyOn(IDBObjectStore.prototype, "delete");
    const clear = vi.spyOn(IDBObjectStore.prototype, "clear");
    s.run({ kind: "deleteCard", cardId: cardId! });
    await s.flush();

    expect(put.mock.calls).toEqual([
      [s.state.lists[listId]],
      [expect.any(String), "replacements"],
      [expect.any(Number), "changeCount"],
    ]);
    expect(remove.mock.calls).toEqual([[cardId]]);
    expect(clear).not.toHaveBeenCalled();
  });
});

describe("requestPersistence", () => {
  it("asks on first run only, and remembers the answer", async () => {
    const name = newDatabase();
    const persist = vi.fn(async () => true);
    const first = await IndexedDbStorage.open(name);
    expect(await requestPersistence(first, { persist })).toBe(true);
    await first.replaceAll(emptyState());

    const second = await IndexedDbStorage.open(name);
    expect(await requestPersistence(second, { persist })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("counts a missing or failing API as a refusal", async () => {
    for (const manager of [
      undefined,
      { persist: () => Promise.reject(new Error("no")) },
    ]) {
      const storage = await IndexedDbStorage.open(newDatabase());
      // `null` stands for a missing API: `undefined` would take the default.
      expect(
        await requestPersistence(storage, manager ?? (null as never)),
      ).toBe(false);
      expect(await storage.persisted()).toBe(false);
    }
  });
});

describe("a database from before Own piles (B19)", () => {
  it("gets the new store, and keeps every Item in My pile", async () => {
    const name = newDatabase();
    const before = await openDB(name, 1, {
      upgrade(db) {
        for (const store of ["boards", "lists", "cards", "items", "sources"])
          db.createObjectStore(store, { keyPath: "id" });
        db.createObjectStore("meta");
      },
    });
    await before.put("meta", 14, "schemaVersion");
    await before.put("items", {
      id: "i",
      createdAt: 1,
      updatedAt: 1,
      text: "Hades",
      metadataMode: "target",
      providerTags: [],
      userTags: [],
      origins: [],
      inMyPile: true,
    });
    before.close();

    const storage = await IndexedDbStorage.open(name);
    const state = await storage.load();
    expect(state.items["i"]).toMatchObject({ ownPileId: "my-pile" });
    expect(state.items["i"]).not.toHaveProperty("inMyPile");
    const s = session(storage, state);
    const [pileId] = s.run({ kind: "createPile", name: "Articles" }).createdIds;
    await s.flush();
    storage.close();
    const again = await (await IndexedDbStorage.open(name)).load();
    expect(again.piles[pileId!]!.name).toBe("Articles");
    expect(again.items).toEqual(state.items);
  });
});
