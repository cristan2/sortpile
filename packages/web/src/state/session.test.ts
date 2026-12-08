import {
  MemoryStorage,
  MAX_NAME_LENGTH,
  sequentialIds,
  type Context,
  type Id,
  type Storage,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { Session } from "./session.ts";

const ctx = (): Context => ({ newId: sequentialIds(), now: () => 1 });

/** A Session on fresh storage, and a way to load what that storage holds, as a reload does. */
async function setup(storage: Storage = new MemoryStorage()) {
  const onChange = vi.fn();
  const session = new Session(await storage.load(), storage, ctx(), onChange);
  /** Lets the unawaited writes finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const reload = async () => {
    await settle();
    return storage.load();
  };
  return { session, storage, onChange, settle, reload };
}

describe("Session", () => {
  it("writes each operation through, so a reload sees it", async () => {
    const { session, reload, onChange } = await setup();
    const board = session.do({ kind: "createBoard", name: "Games" })!
      .createdIds[0] as Id;
    session.do({ kind: "addList", boardId: board, title: "Next" });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(await reload()).toEqual(session.state);
  });

  it("writes undo and redo through as well", async () => {
    const { session, reload } = await setup();
    session.do({ kind: "createBoard", name: "Games" });
    session.undo();
    expect(session.canRedo).toBe(true);
    expect(await reload()).toEqual(session.state);
    expect(session.state.boards).toEqual({});
    session.redo();
    expect(await reload()).toEqual(session.state);
    expect(Object.keys(session.state.boards)).toHaveLength(1);
  });

  it("stores opening a Board and the theme, outside the history", async () => {
    const { session, reload } = await setup();
    const first = session.do({ kind: "createBoard", name: "A" })!.createdIds[0];
    const second = session.do({ kind: "createBoard", name: "B" })!
      .createdIds[0] as Id;
    session.openBoard(second);
    session.setTheme("dark");
    expect(session.state.settings).toMatchObject({
      activeBoardId: second,
      theme: "dark",
    });
    expect(await reload()).toEqual(session.state);
    // Undo skips the switch and removes Board B, so the first Board opens again.
    session.undo();
    expect(session.state.settings.activeBoardId).toBe(first);
    expect(session.state.settings.theme).toBe("dark");
  });

  it("undoing a Board created and opened from the menu opens the first Board again", async () => {
    const { session, reload } = await setup();
    const first = session.createBoard("A");
    const second = session.createBoard("B");
    expect(session.state.settings.activeBoardId).toBe(second);
    session.undo();
    expect(session.state.boards[second!]).toBeUndefined();
    expect(session.state.settings.activeBoardId).toBe(first);
    expect((await reload()).settings.activeBoardId).toBe(first);
  });

  it("does nothing when a Settings change changes nothing", async () => {
    const { session, storage, onChange } = await setup();
    const board = session.createBoard("A")!;
    const write = vi.spyOn(storage, "write");
    onChange.mockClear();
    session.openBoard(board);
    session.setTheme("system");
    expect(write).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports an impossible operation instead of throwing, and stores nothing", async () => {
    const { session, reload, onChange } = await setup();
    const result = session.do({
      kind: "createBoard",
      name: "x".repeat(MAX_NAME_LENGTH + 1),
    });
    expect(result).toBeUndefined();
    expect(session.error).toMatch(/longer than/);
    expect(onChange).toHaveBeenCalledOnce();
    expect((await reload()).boards).toEqual({});
    session.dismissError();
    expect(session.error).toBeNull();
  });

  it("reports a failed write", async () => {
    const storage = new MemoryStorage();
    const { session, settle } = await setup(storage);
    vi.spyOn(storage, "write").mockRejectedValue(new Error("Quota exceeded"));
    session.do({ kind: "createBoard", name: "Games" });
    expect(session.error).toBeNull();
    await settle();
    expect(session.error).toMatch(/could not be saved \(Quota exceeded\)/);
  });
  it("applies a drop as one undoable operation, and nothing for a drop where the Card was", async () => {
    const { session, onChange } = await setup();
    const board = session.createBoard("Games") as Id;
    const list = session.do({ kind: "addList", boardId: board, title: "Next" })!
      .createdIds[0] as Id;
    session.do({ kind: "addItemsFromLines", text: "a\nb", listId: list });
    const [a, b] = session.state.lists[list]!.cardIds as [Id, Id];
    const drop = (gap: number) =>
      session.drop({
        source: { kind: "card", cardId: a },
        target: { kind: "list", listId: list },
        gap,
        shownIds: [a, b],
      });
    onChange.mockClear();
    expect(drop(1)).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
    drop(2);
    expect(session.state.lists[list]!.cardIds).toEqual([b, a]);
    session.undo();
    expect(session.state.lists[list]!.cardIds).toEqual([a, b]);
  });
});

describe("Session.restore", () => {
  const other = async () => {
    const { session, reload } = await setup();
    session.createBoard("Films");
    return reload();
  };

  it("replaces all data and clears the history", async () => {
    const backup = await other();
    const { session, reload } = await setup();
    session.createBoard("Games");
    session.createBoard("Books");
    session.undo();
    const restored = session.restore(backup);
    // Ignored: it belongs to the data being replaced.
    session.do({ kind: "createBoard", name: "Late" });
    await restored;
    expect(session.state).toEqual(backup);
    expect(await reload()).toEqual(backup);
    expect(session.canUndo).toBe(false);
    expect(session.canRedo).toBe(false);
  });

  it("takes the Backup's Piles panel settings, not the current ones", async () => {
    const { session: source, reload } = await setup();
    source.setPilesPanelOpen(false);
    const backup = await reload();
    const { session } = await setup();
    session.openPile("my-pile");
    await session.restore(backup);
    expect(session.state.settings).toMatchObject({
      pilesPanelOpen: false,
      openPileId: null,
    });
  });

  it("changes nothing when the Backup can't be stored", async () => {
    const backup = await other();
    const storage = new MemoryStorage();
    const { session } = await setup(storage);
    session.createBoard("Games");
    const before = session.state;
    vi.spyOn(storage, "replaceAll").mockRejectedValue(new Error("full"));
    await expect(session.restore(backup)).rejects.toThrow("full");
    expect(session.state).toBe(before);
    expect(session.canUndo).toBe(true);
  });
});

describe("the Piles panel's settings", () => {
  it("are stored at once and are not undone", async () => {
    const { session, reload } = await setup();
    session.setPilesPanelOpen(false);
    session.openPile("my-pile");
    expect(session.canUndo).toBe(false);
    expect((await reload()).settings).toMatchObject({
      pilesPanelOpen: false,
      openPileId: "my-pile",
    });
  });
});

describe("Session refresh", () => {
  async function withSource() {
    const env = await setup();
    const sourceId = env.session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ text: "a" }, { text: "b" }],
    })!.createdIds[0] as Id;
    return { ...env, sourceId };
  }
  const texts = (session: Session, sourceId: Id) =>
    session.state.sources[sourceId]!.itemIds.map(
      (id) => session.state.items[id]!.text,
    );

  it("applies the fetched rows as one undoable operation, and stores it", async () => {
    const { session, sourceId, reload } = await withSource();
    const fetch = vi.fn(() => Promise.resolve([{ text: "b" }, { text: "c" }]));
    const running = session.refresh(sourceId, fetch);
    expect(session.refreshing.has(sourceId)).toBe(true);
    // A second refresh of the same Source while one runs is ignored.
    await session.refresh(sourceId, fetch);
    await running;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(session.refreshing.size).toBe(0);
    expect(texts(session, sourceId)).toEqual(["b", "c"]);
    expect(await reload()).toEqual(session.state);
    session.undo();
    expect(texts(session, sourceId)).toEqual(["a", "b"]);
  });

  it("stores a failed fetch's message on the Source, outside the history, and keeps the Pile", async () => {
    const { session, sourceId, reload } = await withSource();
    await session.refresh(sourceId, () =>
      Promise.reject(new Error("The profile is private.")),
    );
    expect(session.state.sources[sourceId]!.lastError).toBe(
      "The profile is private.",
    );
    expect(texts(session, sourceId)).toEqual(["a", "b"]);
    expect(await reload()).toEqual(session.state);
    // Undo takes back the addSource, not the error.
    session.undo();
    expect(session.state.sources).toEqual({});
    session.redo();
    await session.refresh(sourceId, () => Promise.resolve([{ text: "a" }]));
    expect(session.state.sources[sourceId]!.lastError).toBeUndefined();
  });

  it("does nothing for a Source deleted while its fetch ran", async () => {
    const { session, sourceId } = await withSource();
    let finish: (rows: { text: string }[]) => void = () => {};
    const running = session.refresh(
      sourceId,
      () => new Promise((resolve) => (finish = resolve)),
    );
    session.do({ kind: "deleteSource", sourceId, keepCards: false });
    finish([{ text: "z" }]);
    await running;
    expect(session.state.sources).toEqual({});
    expect(session.error).toBeNull();
  });
});
