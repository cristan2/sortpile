import "fake-indexeddb/auto";
import {
  apply,
  changesOf,
  currentSchema,
  emptyState,
  MemoryStorage,
  NewerSchemaError,
  sequentialIds,
  type Context,
  type MemoryDisk,
  type Operation,
  type Schema,
  type State,
  type Storage,
} from "@sortpile/core";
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
      let disk: MemoryDisk | undefined;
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
  const writes: Promise<void>[] = [];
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

describe("IndexedDbStorage", () => {
  afterEach(() => vi.restoreAllMocks());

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

    expect(put.mock.calls.map(([record]) => record)).toEqual([
      s.state.lists[listId],
    ]);
    expect(remove.mock.calls).toEqual([[cardId]]);
    expect(clear).not.toHaveBeenCalled();
  });

  it("stores nothing of a write that fails", async () => {
    const storage = await IndexedDbStorage.open(newDatabase());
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
