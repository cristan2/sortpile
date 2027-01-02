import "fake-indexeddb/auto";
import {
  emptyState,
  fromBackup,
  MemoryStorage,
  MY_PILE_ID,
  sequentialIds,
  toBackup,
  type FetchedPreview,
  type Id,
  type State,
  type Storage,
} from "@sortpile/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexedDbStorage } from "../storage/indexedDb.ts";
import { Session } from "./session.ts";
import type { TabMessage } from "./tabMessage.ts";

/** Two tabs of one browser: two Sessions on one stored data (§11.6). */

/** More than the longest chain here needs: a write, its message, a refusal, a reload and a retry. */
const SETTLE_ROUNDS = 8;

type Opener = () => Promise<Storage>;
let databases = 0;
const backends: [string, () => Opener][] = [
  [
    "MemoryStorage",
    () => {
      const { schemaVersion } = new MemoryStorage();
      const disk = { schemaVersion, state: emptyState() };
      return async () => new MemoryStorage(undefined, disk);
    },
  ],
  [
    "IndexedDbStorage",
    () => {
      const name = `tabs${++databases}`;
      return () => IndexedDbStorage.open(name);
    },
  ],
];

interface Tab {
  readonly session: Session;
  readonly storage: Storage;
  readonly wantPreviews: ReturnType<typeof vi.fn>;
  /** What it told the others. */
  readonly sent: TabMessage[];
}

/** A Board "Games" with the List "Next", which holds "a", open in two tabs. */
async function setup(
  open: Opener,
  { messages = true }: { messages?: boolean } = {},
) {
  const tabs: Tab[] = [];
  const openTab = async (name: string): Promise<Tab> => {
    const storage = await open();
    const wantPreviews = vi.fn();
    const sent: TabMessage[] = [];
    const session = new Session(
      await storage.load(),
      storage,
      { newId: sequentialIds(name), now: () => 1 },
      undefined,
      wantPreviews,
      undefined,
      undefined,
      undefined,
      (message) => {
        sent.push(message);
        if (!messages) return;
        // As a channel does: later, and a copy.
        for (const other of tabs)
          if (other.session !== session)
            setTimeout(
              () => void other.session.takeIn(structuredClone(message)),
            );
      },
    );
    const tab = { session, storage, wantPreviews, sent };
    tabs.push(tab);
    return tab;
  };
  /** Lets the writes, messages and reloads under way finish. */
  const settle = async () => {
    for (let round = 0; round < SETTLE_ROUNDS; round++) {
      for (const { storage } of tabs) await storage.syncPosition();
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
  const stored = async (): Promise<State> => {
    await settle();
    const state = await (await open()).load();
    // As whole as a Backup has to be.
    expect(() => fromBackup(toBackup(state))).not.toThrow();
    return state;
  };
  const one = await openTab("one");
  const board = one.session.createBoard("Games")!;
  const list = one.session.do({
    kind: "addList",
    boardId: board,
    title: "Next",
  })!.createdIds[0]!;
  one.session.do({ kind: "addItemsFromLines", text: "a", listId: list });
  await settle();
  const two = await openTab("two");
  one.sent.length = 0;
  return { one, two, board, list, settle, stored };
}

const add = ({ session }: Tab, listId: Id, text: string) =>
  session.do({ kind: "addItemsFromLines", text, listId });
const cards = (state: State, listId: Id) =>
  state.lists[listId]?.cardIds.map(
    (id) => state.items[state.cards[id]!.itemId]!.text,
  );
const lists = (state: State) => Object.values(state.lists).map((l) => l.title);
const NOT_SAVED = /was not saved, because another tab/;

afterEach(() => vi.restoreAllMocks());

describe.each(backends)("two tabs that hear nothing, on %s", (_, backend) => {
  const open = () => setup(backend(), { messages: false });

  /** The second tab's change is refused: it says so, and shows what is stored. */
  async function expectRefused({
    two,
    stored,
  }: Awaited<ReturnType<typeof open>>) {
    const state = await stored();
    expect(two.session.error).toMatch(NOT_SAVED);
    expect(two.session.state).toEqual({
      ...state,
      settings: {
        ...state.settings,
        activeBoardId: two.session.state.settings.activeBoardId,
      },
    });
    expect(two.session.canUndo).toBe(false);
    return state;
  }

  it("refuse the second Card added to a List, and take it when it is added again", async () => {
    const env = await open();
    add(env.one, env.list, "b");
    await env.settle();
    add(env.two, env.list, "c");
    expect(cards(await expectRefused(env), env.list)).toEqual(["a", "b"]);
    add(env.two, env.list, "c");
    expect(cards(await env.stored(), env.list)).toEqual(["a", "b", "c"]);
  });

  it("refuse the second List", async () => {
    const env = await open();
    const addList = ({ session }: Tab, title: string) =>
      session.do({ kind: "addList", boardId: env.board, title });
    addList(env.one, "Mine");
    await env.settle();
    addList(env.two, "Yours");
    expect(lists(await expectRefused(env))).toEqual(
      expect.arrayContaining(["Next", "Mine"]),
    );
    expect(lists(await env.stored())).not.toContain("Yours");
  });

  it("refuse the second Board, and its opening", async () => {
    const env = await open();
    const films = env.one.session.createBoard("Films")!;
    await env.settle();
    env.two.session.createBoard("Books");
    const state = await expectRefused(env);
    expect(state.settings.boardOrder).toEqual([env.board, films]);
    expect(env.two.session.state.settings.activeBoardId).toBe(env.board);
  });

  it.each(["card", "list", "board"] as const)(
    "refuse a change to a %s that the other deleted",
    async (what) => {
      const env = await open();
      const { board, list } = env;
      const cardId = env.one.session.state.lists[list]!.cardIds[0]!;
      env.one.session.do(
        what === "card"
          ? { kind: "deleteCard", cardId }
          : what === "list"
            ? { kind: "deleteList", listId: list, keepItems: false }
            : { kind: "deleteBoard", boardId: board },
      );
      await env.settle();
      env.two.session.do({ kind: "editCard", cardId, note: "n" });
      const state = await expectRefused(env);
      expect(state.cards[cardId]).toBeUndefined();
      if (what === "board") expect(state.boards).toEqual({});
    },
  );

  it("refuse a change to data that the other restored a Backup over", async () => {
    const env = await open();
    await env.one.session.restore(emptyState());
    expect(env.one.sent).toEqual([null]);
    add(env.two, env.list, "b");
    expect((await expectRefused(env)).items).toEqual({});
  });

  it("refuse a change, or an undo, after the other undid", async () => {
    const env = await open();
    env.one.session.undo();
    await env.settle();
    add(env.two, env.list, "b");
    expect(cards(await expectRefused(env), env.list)).toEqual([]);

    add(env.two, env.list, "c");
    await env.settle();
    env.one.session.undo();
    expect(env.one.session.state.lists).toEqual({});
    expect(cards(await env.stored(), env.list)).toEqual(["c"]);
    expect(env.one.session.error).toMatch(NOT_SAVED);
    expect(cards(env.one.session.state, env.list)).toEqual(["c"]);
  });

  it("store all changes made without waiting, or none when the first is refused", async () => {
    const env = await open();
    for (const text of ["b", "c", "d"]) add(env.one, env.list, text);
    expect(cards(await env.stored(), env.list)).toEqual(["a", "b", "c", "d"]);
    for (const text of ["x", "y", "z"]) add(env.two, env.list, text);
    expect(cards(await expectRefused(env), env.list)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("show what is stored when a change can't be, and say why", async () => {
    const env = await open();
    const { two, list } = env;
    vi.spyOn(two.storage, "write").mockImplementationOnce(() =>
      // What a full disk does to a write: it took its place before it failed.
      two.storage
        .write({ boards: { bad: { id: "bad", name: () => "" } as never } })
        .catch(() => Promise.reject(new Error("Quota exceeded"))),
    );
    add(two, list, "x");
    add(two, list, "y");
    expect(cards(await env.stored(), list)).toEqual(["a"]);
    expect(two.session.error).toMatch(/Quota exceeded/);
    expect(cards(two.session.state, list)).toEqual(["a"]);
    add(two, list, "z");
    expect(cards(await env.stored(), list)).toEqual(["a", "z"]);
  });

  it("keep a tag and a note typed in one when a preview comes in the other", async () => {
    const env = await open();
    const { one, two, list } = env;
    const url = "https://example.com/x";
    add(one, list, url);
    await env.settle();
    await two.session.takeIn(null);
    const cardId = one.session.state.lists[list]!.cardIds[1]!;
    const { itemId } = one.session.state.cards[cardId]!;
    one.session.do({
      kind: "batch",
      operations: [
        { kind: "editCard", cardId, note: "n" },
        { kind: "editItem", itemId, userTags: ["t"] },
      ],
    });
    await env.settle();
    const preview: FetchedPreview = { title: "X", site: "", fetchedAt: 1 };
    two.session.setPreviews(new Map([[url, preview]]));
    const state = await env.stored();
    expect(state.items[itemId]).toMatchObject({ userTags: ["t"], preview });
    expect(state.cards[cardId]!.note).toBe("n");
    expect(two.session.state.items[itemId]).toEqual(state.items[itemId]);
    expect(two.session.error).toBeNull();
  });

  it("store a setting on the other's change, with no message", async () => {
    const env = await open();
    const { one, two, board, list } = env;
    const source = one.session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ text: "s" }],
    })!.createdIds[0]!;
    await env.settle();
    await two.session.takeIn(null);
    one.session.setPileSort(source, { field: "title", direction: "asc" });
    add(one, list, "b");
    await env.settle();
    two.session.setTheme("dark");
    two.session.setPileSort(MY_PILE_ID, { field: "title", direction: "desc" });
    const { settings, ...rest } = await env.stored();
    expect(settings.theme).toBe("dark");
    expect(Object.keys(settings.pileSorts).sort()).toEqual(
      [source, MY_PILE_ID].sort(),
    );
    expect(cards({ settings, ...rest }, list)).toEqual(["a", "b"]);
    expect(two.session.error).toBeNull();

    // Opening a Board that is gone by then stores nothing.
    const films = one.session.createBoard("Films")!;
    await env.settle();
    await two.session.takeIn(null);
    one.session.do({ kind: "deleteBoard", boardId: films });
    await env.settle();
    two.session.openBoard(films);
    expect((await env.stored()).settings.activeBoardId).toBe(board);
    expect(two.session.state.settings.activeBoardId).toBe(board);
  });

  it("notice a setting whose message was lost, so that neither's is written over", async () => {
    const env = await open();
    const { one, two } = env;
    one.session.addPreferredCurrency("SEK");
    await env.settle();
    await two.session.takeIn(null);
    two.session.addPreferredCurrency("NOK");
    const { preferredCurrencies } = (await env.stored()).settings;
    expect(preferredCurrencies).toEqual(expect.arrayContaining(["SEK", "NOK"]));
    // Its own writes are no news to a tab.
    expect(await two.storage.isCurrent()).toBe(true);
  });

  it("keep the reason of a failed write when the user changes something during the reload", async () => {
    const env = await open();
    const { two, list } = env;
    vi.spyOn(two.storage, "write").mockRejectedValueOnce(new Error("Full"));
    const load = two.storage.load.bind(two.storage);
    const during = vi.fn();
    vi.spyOn(two.storage, "load").mockImplementationOnce(async () => {
      // The reload has only begun as it calls this.
      await Promise.resolve();
      during(add(two, list, "y"));
      return load();
    });
    add(two, list, "x");
    await env.settle();
    expect(during.mock.calls).toEqual([[undefined]]);
    expect(two.session.error).toMatch(/Full/);
  });

  it("say that a change during a later reload wasn't saved, though a setting's write failed before", async () => {
    const env = await open();
    const { two, list } = env;
    vi.spyOn(two.storage, "write").mockRejectedValueOnce(new Error("Full"));
    two.session.setTheme("dark");
    await env.settle();
    expect(two.session.error).toMatch(/Full/);
    two.session.dismissError();
    const loading = two.session.reload();
    add(two, list, "b");
    await loading;
    expect(two.session.error).toMatch(NOT_SAVED);
  });

  it("say that a change refused as a reload begins wasn't saved, though a setting's write failed before", async () => {
    const env = await open();
    const { one, two, list } = env;
    vi.spyOn(two.storage, "write").mockRejectedValueOnce(new Error("Full"));
    two.session.setTheme("dark");
    await env.settle();
    two.session.dismissError();
    add(one, list, "b");
    await env.settle();
    // Its write is under way when the data is loaded again for another reason.
    expect(add(two, list, "c")).toBeDefined();
    await two.session.reload();
    await env.settle();
    expect(two.session.error).toMatch(NOT_SAVED);
  });

  it("don't count a setting twice when the message of it comes after it was loaded", async () => {
    const env = await open();
    const { one, two } = env;
    one.session.addPreferredCurrency("SEK");
    await env.settle();
    const loading = two.session.reload();
    const late = two.session.takeIn(one.sent[0]!);
    await Promise.all([loading, late]);
    expect(await two.storage.isCurrent()).toBe(true);
    expect(two.session.state.settings.preferredCurrencies).toContain("SEK");
  });

  it("take a change after a Restore, and a setting made before it, when it overlaps a reload", async () => {
    const env = await open();
    const { two, list } = env;
    const loading = two.session.reload();
    two.session.setTheme("dark");
    await Promise.all([loading, two.session.restore(two.session.state)]);
    add(two, list, "b");
    const state = await env.stored();
    expect(cards(state, list)).toEqual(["a", "b"]);
    expect(state.settings.theme).toBe("dark");
    expect(two.session.error).toBeNull();
  });

  it("store a Board that is there as the open one when one deletes the other's", async () => {
    const env = await open();
    const films = env.one.session.createBoard("Films")!;
    await env.settle();
    await env.two.session.takeIn(null);
    env.two.session.openBoard(env.board);
    await env.settle();
    env.one.session.do({ kind: "deleteBoard", boardId: env.board });
    expect((await env.stored()).settings.activeBoardId).toBe(films);
  });

  it("leave each new Item once after two automatic refreshes of one Source", async () => {
    const env = await open();
    const { one, two } = env;
    const source = one.session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ text: "s" }],
    })!.createdIds[0]!;
    await env.settle();
    await two.session.takeIn(null);
    const refresh = ({ session }: Tab) =>
      session.refresh(
        source,
        () => Promise.resolve([{ text: "s" }, { text: "t" }]),
        undefined,
        { automatic: true },
      );
    await Promise.all([refresh(one), refresh(two)]);
    const state = await env.stored();
    expect(
      state.sources[source]!.itemIds.map((id) => state.items[id]!.text).sort(),
    ).toEqual(["s", "t"]);
    expect(Object.values(state.items)).toHaveLength(3);
    expect(two.session.state.items).toEqual(state.items);
    expect(two.session.error).toBeNull();
  });
});

describe.each(backends)(
  "two tabs that hear each other, on %s",
  (_, backend) => {
    const open = () => setup(backend());

    it("show and keep each other's changes, without loading the data again", async () => {
      const { one, two, list, settle, stored } = await open();
      const loads = [one, two].map(({ storage }) => vi.spyOn(storage, "load"));
      const untouched = Object.values(two.session.state.boards);
      add(one, list, "b");
      await settle();
      expect(two.session.canUndo).toBe(false);
      add(two, list, "c");
      await settle();
      add(one, list, "d");
      const state = await stored();
      expect(cards(state, list)).toEqual(["a", "b", "c", "d"]);
      expect(one.session.state).toEqual(state);
      expect(two.session.state).toEqual(state);
      for (const load of loads) expect(load).not.toHaveBeenCalled();
      for (const board of untouched)
        expect(two.session.state.boards[board.id]).toBe(board);
      for (const { session } of [one, two]) expect(session.error).toBeNull();
      // Each tab fetches for itself.
      expect(two.wantPreviews).toHaveBeenCalled();
    });

    it("lose the undo history to the other's change, but not to its settings", async () => {
      const { one, two, board, list, settle } = await open();
      add(two, list, "b");
      await settle();
      expect(two.session.canUndo).toBe(true);
      expect(one.session.canUndo).toBe(false);
      one.session.setStoreCountry("DE");
      one.session.setTheme("dark");
      await settle();
      expect(two.session.state.settings.storeCountry).toBe("DE");
      expect(two.session.state.settings.theme).toBe("system");
      expect(two.session.canUndo).toBe(true);
      one.session.do({ kind: "addList", boardId: board, title: "Later" });
      await settle();
      expect(two.session.canUndo).toBe(false);
    });

    it("keep their own open Board, or open the first when it is deleted", async () => {
      const { one, two, board, settle, stored } = await open();
      const films = one.session.createBoard("Films")!;
      await settle();
      expect(two.session.state.settings.activeBoardId).toBe(board);
      one.session.do({ kind: "deleteBoard", boardId: board });
      await settle();
      expect(two.session.state.settings.activeBoardId).toBe(films);
      await stored();
    });

    it("load the data again after a Restore, once", async () => {
      const { one, two, settle } = await open();
      await one.session.restore(one.session.state);
      await settle();
      expect(two.session.replacements).toBe(1);
      // Nothing new: this tab is current.
      await two.session.takeIn(null);
      expect(two.session.replacements).toBe(1);
    });

    it("load the data again after a message that doesn't follow, as one was lost", async () => {
      const { one, two, list, settle } = await setup(backend(), {
        messages: false,
      });
      add(one, list, "b");
      add(one, list, "c");
      await settle();
      await two.session.takeIn(one.sent[1]!);
      expect(cards(two.session.state, list)).toEqual(["a", "b", "c"]);
      expect(two.session.replacements).toBe(1);
      // The lost one comes late.
      await two.session.takeIn(one.sent[0]!);
      expect(two.session.replacements).toBe(1);
    });

    it("don't take in records of another version of the app", async () => {
      const { one, two, list, settle } = await open();
      const { schemaVersion } = two.storage;
      vi.spyOn(one.storage, "schemaVersion", "get").mockReturnValue(
        schemaVersion + 1,
      );
      add(one, list, "b");
      await settle();
      expect(two.session.replacements).toBe(1);
    });

    it("take in a change that comes while the data is being loaded", async () => {
      const { one, two, list, settle } = await open();
      const loading = two.session.reload();
      add(one, list, "b");
      add(one, list, "c");
      await loading;
      await settle();
      expect(cards(two.session.state, list)).toEqual(["a", "b", "c"]);
    });

    it("tell the user of a change made while the data is loaded again, and put off the rest", async () => {
      const { two, list, stored } = await open();
      const loading = two.session.reload();
      expect(add(two, list, "b")).toBeUndefined();
      expect(two.session.error).toMatch(NOT_SAVED);
      two.session.setTheme("dark");
      await loading;
      expect((await stored()).settings.theme).toBe("dark");
      expect(two.session.state.settings.theme).toBe("dark");
    });

    it("end the same after both change at once", async () => {
      const { one, two, list, stored } = await open();
      add(one, list, "b");
      add(two, list, "c");
      const state = await stored();
      expect(cards(state, list)).toEqual(["a", "b"]);
      expect(two.session.error).toMatch(NOT_SAVED);
      for (const { session } of [one, two])
        expect(session.state).toEqual(state);
    });
  },
);
