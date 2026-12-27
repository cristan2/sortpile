import {
  emptyState,
  MemoryStorage,
  MAX_NAME_LENGTH,
  sequentialIds,
  type Context,
  type Id,
  type Storage,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { SessionEndedError } from "../access/access.ts";
import { STARTER_BOARD_NAME, STARTER_LIST_TITLE } from "../names.ts";
import { PartialFetchError } from "../sources/adapter.ts";
import { Session, type FileRefresh } from "./session.ts";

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

describe("the Piles panel's width", () => {
  it("is stored within its limits and not undone", async () => {
    const { session, reload } = await setup();
    session.setPilesPanelWidth(400.4);
    expect(session.canUndo).toBe(false);
    expect((await reload()).settings.pilesPanelWidth).toBe(400);
    session.setPilesPanelWidth(1);
    expect(session.state.settings.pilesPanelWidth).toBe(200);
    session.setPilesPanelWidth(9999);
    expect(session.state.settings.pilesPanelWidth).toBe(640);
  });
});

describe("the Store country", () => {
  it("is filled with Romania, whatever the locale, and stored", async () => {
    const { session, reload } = await setup();
    session.fillStoreCountry();
    expect(session.canUndo).toBe(false);
    expect((await reload()).settings.storeCountry).toBe("RO");
  });

  it("is not filled again once set", async () => {
    const { session } = await setup();
    session.setStoreCountry("GB");
    session.fillStoreCountry();
    expect(session.state.settings.storeCountry).toBe("GB");
  });
});

describe("the starter Board", () => {
  it("is created on a first run with one empty List, opened, stored, and not undoable", async () => {
    const { session, reload } = await setup();
    session.createStarterBoard();
    const [board] = Object.values(session.state.boards);
    expect(board?.name).toBe(STARTER_BOARD_NAME);
    expect(session.state.settings.activeBoardId).toBe(board?.id);
    const lists = Object.values(session.state.lists);
    expect(lists.map((list) => [list.title, list.cardIds])).toEqual([
      [STARTER_LIST_TITLE, []],
    ]);
    expect(session.canUndo).toBe(false);
    expect(await reload()).toEqual(session.state);
  });

  it("is stored in one write, so its Board is never stored without its List", async () => {
    const storage = new MemoryStorage();
    const { session } = await setup(storage);
    const write = vi.spyOn(storage, "write");
    session.createStarterBoard();
    expect(write).toHaveBeenCalledOnce();
  });

  it("is not created when there is data already", async () => {
    const { session } = await setup();
    session.do({ kind: "addItemsFromLines", text: "a" });
    session.createStarterBoard();
    expect(Object.keys(session.state.boards)).toEqual([]);
  });

  it("is not created twice", async () => {
    const { session } = await setup();
    session.createStarterBoard();
    session.createStarterBoard();
    expect(Object.keys(session.state.boards)).toHaveLength(1);
  });
});

describe("the Preferred currencies", () => {
  it("are stored, without repeats or unknown codes, and not undone", async () => {
    const { session, reload } = await setup();
    session.setPreferredCurrencies(["RON", "EUR", "RON", "XXX"]);
    expect(session.canUndo).toBe(false);
    expect((await reload()).settings.preferredCurrencies).toEqual([
      "RON",
      "EUR",
    ]);
  });

  it("take an added currency once, after the defaults when missing", async () => {
    const { session } = await setup();
    session.addPreferredCurrency("RON");
    expect(session.state.settings.preferredCurrencies).toBeUndefined();
    session.addPreferredCurrency("nope");
    session.addPreferredCurrency("USD");
    expect(session.state.settings.preferredCurrencies).toEqual([
      "EUR",
      "RON",
      "USD",
    ]);
    expect(session.canUndo).toBe(false);
  });

  it("stay empty once the user removes them all", async () => {
    const { session } = await setup();
    session.setPreferredCurrencies([]);
    session.addPreferredCurrency("RON");
    expect(session.state.settings.preferredCurrencies).toEqual(["RON"]);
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

  it("tops the Pile up instead when the Source's fetch holds only its latest entries", async () => {
    const { session, sourceId } = await withSource();
    await session.refresh(
      sourceId,
      () => Promise.resolve([{ text: "c" }]),
      () => "topUpSource",
    );
    expect(texts(session, sourceId)).toEqual(["a", "b", "c"]);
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

  it("stores nothing for a fetch that finds the session ended", async () => {
    const { session, sourceId } = await withSource();
    const before = session.state;
    await session.refresh(sourceId, () =>
      Promise.reject(new SessionEndedError()),
    );
    expect(session.state).toBe(before);
    expect(session.refreshing.size).toBe(0);
  });

  it("tops the Pile up with a partial fetch's rows and shows its message", async () => {
    const { session, sourceId, reload } = await withSource();
    await session.refresh(sourceId, () =>
      Promise.reject(
        new PartialFetchError("GOG returned only 1 of 3.", [{ text: "c" }]),
      ),
    );
    // Nothing the missing part holds is removed.
    expect(texts(session, sourceId)).toEqual(["a", "b", "c"]);
    expect(session.state.sources[sourceId]!.lastError).toBe(
      "GOG returned only 1 of 3.",
    );
    expect(await reload()).toEqual(session.state);
  });

  it("applies an uploaded file's refreshes as one undoable step, and the errors of the Sources it lacks", async () => {
    const { session, sourceId, reload } = await withSource();
    const otherId = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "T", config: {} },
      rows: [{ text: "x" }],
    })!.createdIds[0] as Id;
    const missingId = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "U", config: {} },
      rows: [{ text: "m" }],
    })!.createdIds[0] as Id;
    let finish: () => void = () => {};
    const read = vi.fn(
      () =>
        new Promise<FileRefresh>(
          (resolve) =>
            (finish = () =>
              resolve({
                refreshes: [
                  { sourceId, rows: [{ text: "c" }] },
                  { sourceId: otherId, rows: [{ text: "y" }] },
                ],
                errors: [{ sourceId: missingId, message: "No such file." }],
              })),
        ),
    );
    const running = session.refreshFromFile(sourceId, read);
    expect(session.refreshing.has(sourceId)).toBe(true);
    // A second upload to the same Pile while one is read is ignored.
    expect(await session.refreshFromFile(sourceId, read)).toBe(false);
    finish();
    expect(await running).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(session.refreshing.size).toBe(0);
    expect(texts(session, sourceId)).toEqual(["c"]);
    expect(texts(session, otherId)).toEqual(["y"]);
    expect(texts(session, missingId)).toEqual(["m"]);
    expect(session.state.sources[missingId]!.lastError).toBe("No such file.");
    expect(await reload()).toEqual(session.state);
    session.undo();
    expect(texts(session, sourceId)).toEqual(["a", "b"]);
    expect(texts(session, otherId)).toEqual(["x"]);
  });

  it("says that an uploaded file was not applied when the data is being replaced", async () => {
    const { session, storage, sourceId } = await withSource();
    let stored: () => void = () => {};
    vi.spyOn(storage, "replaceAll").mockReturnValue(
      new Promise((resolve) => (stored = resolve)),
    );
    let restoring: Promise<void> | undefined;
    const applied = await session.refreshFromFile(sourceId, async () => {
      restoring = session.restore(session.state);
      return { refreshes: [{ sourceId, rows: [] }], errors: [] };
    });
    stored();
    await restoring;
    expect(applied).toBe(false);
    expect(texts(session, sourceId)).toEqual(["a", "b"]);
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

describe("Session previews", () => {
  const preview = (title: string, fetchedAt: number) => ({
    title,
    site: "example.com",
    fetchedAt,
  });

  async function withItems(lines: string) {
    const wantPreviews = vi.fn();
    const storage = new MemoryStorage();
    const onChange = vi.fn();
    const session = new Session(
      await storage.load(),
      storage,
      ctx(),
      onChange,
      wantPreviews,
    );
    const created = session.do({ kind: "addItemsFromLines", text: lines })!
      .createdIds as Id[];
    const reload = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      return storage.load();
    };
    return { session, wantPreviews, onChange, created, reload };
  }

  it("names the Items an operation adds, for their previews", async () => {
    const { wantPreviews, created } = await withItems(
      "https://a.example/\nSome text",
    );
    expect(wantPreviews).toHaveBeenCalledWith(created);
  });

  it("names an Item whose Target URL an edit changed, and not one that only moved", async () => {
    const { session, wantPreviews, created } =
      await withItems("https://a.example/");
    wantPreviews.mockClear();
    session.do({
      kind: "editItem",
      itemId: created[0]!,
      targetUrl: "https://b.example/",
    });
    expect(wantPreviews).toHaveBeenCalledWith([created[0]]);
  });

  it("names a Source's Items after its refresh", async () => {
    const { session, wantPreviews } = await withItems("x");
    const sourceId = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ targetUrl: "https://a.example/" }],
    })!.createdIds[0] as Id;
    wantPreviews.mockClear();
    await session.refresh(sourceId, () =>
      Promise.resolve([
        { targetUrl: "https://a.example/" },
        { targetUrl: "https://b.example/" },
      ]),
    );
    expect(wantPreviews).toHaveBeenLastCalledWith(
      session.state.sources[sourceId]!.itemIds,
    );
    expect(session.state.sources[sourceId]!.itemIds).toHaveLength(2);
  });

  it("stores fetched previews on every Item with that Metadata URL, with their provider tags, outside the history", async () => {
    const { session, created, reload } = await withItems(
      "https://a.example/\nhttps://b.example/",
    );
    session.setPreviews(
      new Map([
        [
          "https://a.example/",
          { ...preview("A", 5), providerTags: ["Puzzle"] },
        ],
      ]),
    );
    const item = session.state.items[created[0]!]!;
    expect(item.preview).toEqual(preview("A", 5));
    expect(item.providerTags).toEqual(["Puzzle"]);
    expect(session.state.items[created[1]!]!.preview).toBeUndefined();
    expect(await reload()).toEqual(session.state);
    // Not an operation: undo takes back the add, there being nothing else to undo.
    session.undo();
    expect(session.state.items).toEqual({});
    expect(session.canUndo).toBe(false);
  });

  it("keeps a newer preview over an older one that arrives late", async () => {
    const { session, created } = await withItems("https://a.example/");
    session.setPreviews(new Map([["https://a.example/", preview("New", 9)]]));
    session.setPreviews(new Map([["https://a.example/", preview("Old", 3)]]));
    expect(session.state.items[created[0]!]!.preview?.title).toBe("New");
  });

  it("keeps a preview through undo and redo of an operation that touched its Item", async () => {
    const { session, reload } = await withItems("x");
    const sourceId = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ targetUrl: "https://a.example/" }],
    })!.createdIds[0] as Id;
    const itemId = session.state.sources[sourceId]!.itemIds[0]!;
    session.setPreviews(new Map([["https://a.example/", preview("A", 5)]]));
    // A refresh that moves the Item down its Pile changes its origin, so undo puts back its record.
    const result = session.do({
      kind: "refreshSource",
      sourceId,
      rows: [
        { targetUrl: "https://b.example/" },
        { targetUrl: "https://a.example/" },
      ],
    })!;
    expect(result.inverse.patch.items).toHaveProperty(itemId);
    session.setPreviews(new Map([["https://a.example/", preview("A2", 7)]]));
    session.undo();
    expect(session.state.items[itemId]!.preview?.title).toBe("A2");
    expect(await reload()).toEqual(session.state);
    session.redo();
    expect(session.state.items[itemId]!.preview?.title).toBe("A2");
    expect(await reload()).toEqual(session.state);
  });

  it("lets undo of a URL edit bring back the old URL's own preview", async () => {
    const { session, created } = await withItems("https://a.example/");
    const itemId = created[0]!;
    session.setPreviews(new Map([["https://a.example/", preview("A", 5)]]));
    session.do({ kind: "editItem", itemId, targetUrl: "https://b.example/" });
    session.setPreviews(new Map([["https://b.example/", preview("B", 6)]]));
    session.undo();
    expect(session.state.items[itemId]!.preview?.title).toBe("A");
  });
});

describe("Session catalog entries", () => {
  const entry = {
    catalog: "tmdb" as const,
    id: "329865",
    url: "https://www.themoviedb.org/movie/329865",
  };
  const key = "title:2016:arrival";

  /** A Session with a film Source delivering one Letterboxd film with a catalogQuery. */
  async function withFilm(
    useSharedMetadata = true,
    rowPreview?: { title: string; site: string },
  ) {
    const wantPreviews = vi.fn();
    const wantCatalogEntries = vi.fn();
    const storage = new MemoryStorage();
    const session = new Session(
      await storage.load(),
      storage,
      ctx(),
      () => {},
      wantPreviews,
      wantCatalogEntries,
    );
    const [sourceId, itemId] = session.do({
      kind: "addSource",
      source: {
        kind: "fake",
        name: "Films",
        config: {},
        type: "film",
        useSharedMetadata,
      },
      rows: [
        {
          targetUrl: "https://boxd.it/a",
          catalogQuery: { title: "Arrival", year: 2016 },
          ...(rowPreview === undefined ? {} : { preview: rowPreview }),
        },
      ],
    })!.createdIds as [Id, Id];
    const reload = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      return storage.load();
    };
    return {
      session,
      sourceId,
      itemId,
      wantPreviews,
      wantCatalogEntries,
      reload,
    };
  }

  it("asks for a GOG link's catalog entry once its page gives the product id (§5.5.4)", async () => {
    const wantCatalogEntries = vi.fn();
    const storage = new MemoryStorage();
    const session = new Session(
      await storage.load(),
      storage,
      ctx(),
      () => {},
      () => {},
      wantCatalogEntries,
    );
    const url = "https://www.gog.com/en/game/cyberpunk_2077";
    const [, itemId] = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "Games", config: {}, type: "game" },
      rows: [{ targetUrl: url }],
    })!.createdIds as [Id, Id];
    wantCatalogEntries.mockClear();
    session.setPreviews(
      new Map([
        [
          url,
          {
            title: "Cyberpunk 2077",
            site: "GOG.com",
            fetchedAt: 1,
            gogProductId: "2093619782",
          },
        ],
      ]),
    );
    expect(session.state.items[itemId]!.catalogQuery).toEqual({
      gogProductId: "2093619782",
    });
    expect(wantCatalogEntries).toHaveBeenCalledWith([itemId]);
  });

  it("names the Items an operation touched, for their catalog entries", async () => {
    const { itemId, wantCatalogEntries } = await withFilm();
    expect(wantCatalogEntries).toHaveBeenCalledWith([itemId]);
  });

  it("stores an entry outside the history, and asks for the catalog-mode Item's new preview", async () => {
    const { session, itemId, wantPreviews, reload } = await withFilm();
    wantPreviews.mockClear();
    session.setCatalogEntries(new Map([[key, entry]]));
    expect(session.state.items[itemId]!.catalogEntry).toEqual(entry);
    expect(wantPreviews).toHaveBeenCalledWith([itemId]);
    expect(await reload()).toEqual(session.state);
    session.undo();
    expect(session.state.items).toEqual({});
    expect(session.canUndo).toBe(false);
  });

  it("drops a catalog-mode Item's row preview when an entry moves its Metadata URL, so TMDB's is fetched", async () => {
    const { session, itemId } = await withFilm(true, {
      title: "Arrival (2016)",
      site: "Letterboxd",
    });
    expect(session.state.items[itemId]!.preview?.site).toBe("Letterboxd");
    session.setCatalogEntries(new Map([[key, entry]]));
    expect(session.state.items[itemId]!.preview).toBeUndefined();
  });

  it("keeps a target-mode Item's row preview when it gains an entry", async () => {
    const { session, itemId } = await withFilm(false, {
      title: "Arrival (2016)",
      site: "Letterboxd",
    });
    session.setCatalogEntries(new Map([[key, entry]]));
    expect(session.state.items[itemId]!.preview?.site).toBe("Letterboxd");
  });

  it("asks for the new preview when the user switches an Item to its catalog entry, and undo puts the old one back", async () => {
    const { session, itemId, wantPreviews } = await withFilm(false, {
      title: "Arrival (2016)",
      site: "Letterboxd",
    });
    session.setCatalogEntries(new Map([[key, entry]]));
    wantPreviews.mockClear();
    session.do({ kind: "editItem", itemId, metadataMode: "catalog" });
    expect(session.state.items[itemId]!.preview).toBeUndefined();
    expect(wantPreviews).toHaveBeenCalledWith([itemId]);
    session.setPreviews(
      new Map([[entry.url, { title: "Arrival", site: "TMDB", fetchedAt: 5 }]]),
    );
    expect(session.state.items[itemId]!.preview?.site).toBe("TMDB");
    session.undo();
    expect(session.state.items[itemId]).toMatchObject({
      metadataMode: "target",
      preview: { site: "Letterboxd" },
    });
  });

  it("stores an entry on a target-mode Item without asking for a preview", async () => {
    const { session, itemId, wantPreviews } = await withFilm(false);
    wantPreviews.mockClear();
    session.setCatalogEntries(new Map([[key, entry]]));
    expect(session.state.items[itemId]!.catalogEntry).toEqual(entry);
    expect(wantPreviews).not.toHaveBeenCalled();
  });

  it("keeps an entry, and the preview it brought, through undo and redo of an operation that touched its Item", async () => {
    const { session, sourceId, itemId, reload } = await withFilm();
    session.setCatalogEntries(new Map([[key, entry]]));
    session.setPreviews(
      new Map([[entry.url, { title: "Arrival", site: "TMDB", fetchedAt: 5 }]]),
    );
    session.do({
      kind: "refreshSource",
      sourceId,
      rows: [
        { targetUrl: "https://boxd.it/b" },
        {
          targetUrl: "https://boxd.it/a",
          catalogQuery: { title: "Arrival", year: 2016 },
        },
      ],
    });
    session.undo();
    const item = session.state.items[itemId]!;
    expect(item.catalogEntry).toEqual(entry);
    expect(item.preview?.site).toBe("TMDB");
    expect(await reload()).toEqual(session.state);
    session.redo();
    expect(session.state.items[itemId]!.catalogEntry).toEqual(entry);
    expect(session.state.items[itemId]!.preview?.site).toBe("TMDB");
  });
});

describe("Session completion times (§5.8)", () => {
  /** A Session with one hand-added Steam game that has its IGDB entry, and what it asked times for. */
  async function withGame() {
    const wantCompletionTimes = vi.fn();
    const onCounted = vi.fn();
    const storage = new MemoryStorage();
    const session = new Session(
      emptyState(),
      storage,
      ctx(),
      undefined,
      undefined,
      undefined,
      onCounted,
      wantCompletionTimes,
    );
    const itemId = session.do({
      kind: "addItemsFromLines",
      text: "https://store.steampowered.com/app/620/",
    })!.createdIds[0]!;
    wantCompletionTimes.mockClear();
    session.setCatalogEntries(
      new Map([
        ["steam:620", { catalog: "igdb", id: "72", url: "https://x.example/" }],
      ]),
    );
    onCounted.mockClear();
    return { session, storage, itemId, wantCompletionTimes, onCounted };
  }
  const times = (fetchedAt: number) =>
    new Map([["72", { normally: 37309, gameId: "72", fetchedAt }]]);

  it("asks for them when an Item gets its entry, and stores them without an undo step or a change", async () => {
    const { session, storage, itemId, wantCompletionTimes, onCounted } =
      await withGame();
    expect(wantCompletionTimes).toHaveBeenCalledWith([itemId]);
    session.setCompletionTimes(times(5));
    expect(session.state.items[itemId]!.completionTimes?.normally).toBe(37309);
    expect(onCounted).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve));
    expect(await storage.load()).toEqual(session.state);
    session.undo();
    expect(session.state.items).toEqual({});
  });

  it("keeps newer times through undo and redo of a typed one", async () => {
    const { session, itemId } = await withGame();
    session.do({ kind: "editItem", itemId, manualCompletionTime: 60 });
    session.setCompletionTimes(times(5));
    session.undo();
    const undone = session.state.items[itemId]!;
    expect(undone.manualCompletionTime).toBeUndefined();
    expect(undone.completionTimes?.fetchedAt).toBe(5);
    session.setCompletionTimes(times(6));
    session.redo();
    const redone = session.state.items[itemId]!;
    expect(redone.manualCompletionTime).toBe(60);
    expect(redone.completionTimes?.fetchedAt).toBe(6);
  });
});

describe("what counts as a change (§17.3)", () => {
  /** A Session with a Board, a Source of one URL Item, and a way to see what a step adds to the count. */
  async function counting() {
    const onCounted = vi.fn();
    const storage = new MemoryStorage();
    const session = new Session(
      emptyState(),
      storage,
      ctx(),
      undefined,
      undefined,
      undefined,
      onCounted,
    );
    const boardId = session.createBoard("Games")!;
    const sourceId = session.do({
      kind: "addSource",
      source: { kind: "fake", name: "S", config: {} },
      rows: [{ targetUrl: "https://example.com/a" }],
    })!.createdIds[0] as Id;
    /** By how much `step` raises the count; `onCounted` must have run as often. */
    const added = async (step: () => unknown) => {
      const before = (await storage.syncPosition()).changeCount;
      onCounted.mockClear();
      await step();
      const count = (await storage.syncPosition()).changeCount - before;
      expect(onCounted).toHaveBeenCalledTimes(count);
      return count;
    };
    return { session, storage, boardId, sourceId, added };
  }
  const rows = (...texts: string[]) => texts.map((text) => ({ text }));

  it("counts operations, undo, redo, a Restore and shared settings", async () => {
    const { session, boardId, added } = await counting();
    const steps: (() => unknown)[] = [
      () => session.do({ kind: "renameBoard", boardId, name: "Played" }),
      () => session.undo(),
      () => session.redo(),
      () => session.restore(session.state),
      () =>
        session.setPileSort("my-pile", { field: "title", direction: "asc" }),
      () => session.setPileFilter("my-pile", { hasDemo: "include" }),
      () => session.setStoreCountry("DE"),
      () => session.setPreferredCurrencies(["EUR"]),
    ];
    for (const step of steps)
      expect(await added(step), step.toString()).toBe(1);
  });

  it("doesn't count the device-only settings, a filled-in Store country or the starter Board", async () => {
    const { session, storage, boardId, added } = await counting();
    const other = session.createBoard("Films")!;
    const steps: (() => unknown)[] = [
      () => session.openBoard(boardId),
      () => session.setTheme("dark"),
      () => session.setPilesPanelOpen(false),
      () => session.setPilesPanelWidth(400),
      () => session.openPile("my-pile"),
      () => session.closePile(),
      () => session.fillStoreCountry(),
    ];
    for (const step of steps) {
      const before = session.state;
      expect(await added(step), step.toString()).toBe(0);
      expect(session.state, step.toString()).not.toBe(before);
    }
    expect(await storage.load()).toEqual(session.state);
    expect(session.state.boards[other]).toBeDefined();

    const fresh = new MemoryStorage();
    new Session(emptyState(), fresh, ctx()).createStarterBoard();
    expect(Object.keys((await fresh.load()).boards)).toHaveLength(1);
    expect((await fresh.syncPosition()).changeCount).toBe(0);
  });

  it("doesn't count previews, catalog entries or a Source's error", async () => {
    const { session, sourceId, added } = await counting();
    const url = "https://example.com/a";
    expect(
      await added(() =>
        session.setPreviews(
          new Map([[url, { title: "A", site: "example.com", fetchedAt: 1 }]]),
        ),
      ),
    ).toBe(0);
    expect(
      Object.values(session.state.items).some((i) => i.preview !== undefined),
    ).toBe(true);
    expect(await added(() => session.setSourceError(sourceId, "No."))).toBe(0);
    expect(session.state.sources[sourceId]!.lastError).toBe("No.");

    session.do({
      kind: "addItemsFromLines",
      text: "https://www.imdb.com/title/tt0113277/",
    });
    const entry = {
      catalog: "tmdb",
      id: "949",
      url: "https://www.themoviedb.org/movie/949",
    } as const;
    expect(
      await added(() =>
        session.setCatalogEntries(new Map([["imdb:tt0113277", entry]])),
      ),
    ).toBe(0);
    expect(
      Object.values(session.state.items).some(
        (i) => i.catalogEntry !== undefined,
      ),
    ).toBe(true);
  });

  it("counts a refresh the user asks for and an uploaded file, not an automatic refresh", async () => {
    const { session, sourceId, added } = await counting();
    const automatic = (fetch: () => Promise<{ text: string }[]>) =>
      session.refresh(sourceId, fetch, undefined, { automatic: true });
    expect(await added(() => automatic(async () => rows("b")))).toBe(0);
    expect(
      await added(() => automatic(() => Promise.reject(new Error("no")))),
    ).toBe(0);
    expect(
      await added(() => session.refresh(sourceId, async () => rows("c"))),
    ).toBe(1);
    expect(
      await added(() =>
        session.refreshFromFile(sourceId, async () => ({
          refreshes: [{ sourceId, rows: rows("d") }],
          errors: [],
        })),
      ),
    ).toBe(1);
  });

  it("counts an automatic refresh that the user asks for while it runs", async () => {
    const { session, sourceId, added } = await counting();
    let finish: (rows: { text: string }[]) => void = () => {};
    const fetch = () =>
      new Promise<{ text: string }[]>((resolve) => (finish = resolve));
    expect(
      await added(async () => {
        const running = session.refresh(sourceId, fetch, undefined, {
          automatic: true,
        });
        await session.refresh(sourceId, fetch);
        finish(rows("b"));
        await running;
      }),
    ).toBe(1);
    // Only that one: the next automatic refresh is one again.
    expect(
      await added(() =>
        session.refresh(sourceId, async () => rows("c"), undefined, {
          automatic: true,
        }),
      ),
    ).toBe(0);
  });
});
