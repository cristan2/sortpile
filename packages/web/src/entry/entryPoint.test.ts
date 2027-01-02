import {
  DEFAULT_PILE_ID,
  ENTRY_POINT_VERSION,
  emptyState,
  fromBackup,
  MemoryStorage,
  MY_PILE_ID,
  sequentialIds,
  toBackup,
  type EntryPointAnswer,
  type EntryPointAnswers,
  type EntryPointQuestion,
  type HandedPage,
  type Id,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { Session } from "../state/session.ts";
import { openEntryPoint, type MessageWindow } from "./entryPoint.ts";

type MemoryDisk = NonNullable<ConstructorParameters<typeof MemoryStorage>[1]>;

const ORIGIN = "https://app.example";
const NOW = 1_000;

/** A window that gives each message to its listeners, as a page's own does. */
class FakeWindow {
  readonly location = { origin: ORIGIN };
  readonly sent: unknown[] = [];
  readonly #listeners: ((event: unknown) => void)[] = [];

  addEventListener(_type: string, listener: (event: unknown) => void): void {
    this.#listeners.push(listener);
  }

  postMessage(message: unknown): void {
    this.sent.push(message);
    this.receive({ data: message, source: this, origin: ORIGIN });
  }

  receive(event: object): void {
    for (const listener of this.#listeners) listener(event);
  }
}

/** The app with a Board "Shopping" that has the Lists "Buy" and "Later", and the entry point open on it. */
async function setup({
  ready = Promise.resolve() as Promise<unknown>,
  free = () => Promise.resolve(),
} = {}) {
  const disk: MemoryDisk = {
    schemaVersion: new MemoryStorage().schemaVersion,
    state: emptyState(),
  };
  const storage = new MemoryStorage(undefined, disk);
  const wantPreviews = vi.fn();
  const session = new Session(
    await storage.load(),
    storage,
    { newId: sequentialIds(), now: () => NOW },
    undefined,
    wantPreviews,
  );
  const board = session.createBoard("Shopping")!;
  const list = (title: string) =>
    session.do({ kind: "addList", boardId: board, title })!.createdIds[0] as Id;
  const [buy, later] = [list("Buy"), list("Later")];
  const said: string[] = [];
  const target = new FakeWindow();
  openEntryPoint(
    {
      get state() {
        return session.state;
      },
      addPage: (op) => session.addPage(op),
      catchUp: () => session.catchUp(),
      moveCardTo: (cardId, destination) =>
        session.moveCardTo(cardId, destination),
      say: (message) => said.push(message),
    },
    ready,
    free,
    target as unknown as MessageWindow,
    () => NOW,
  );
  let next = 0;
  const post = (question: unknown, version = ENTRY_POINT_VERSION) => {
    const id = `q${++next}`;
    target.postMessage({ sortpile: "request", version, id, question });
    return id;
  };
  const answerOf = (id: string) =>
    (target.sent as EntryPointAnswer[]).find(
      (message) => message.sortpile === "answer" && message.id === id,
    );
  const ask = async <K extends EntryPointQuestion["kind"]>(
    question: EntryPointQuestion & { readonly kind: K },
  ): Promise<EntryPointAnswers[K]> => {
    const id = post(question);
    const message = await vi.waitFor(() => {
      const found = answerOf(id);
      if (found === undefined) throw new Error("No answer yet.");
      return found;
    });
    if (!message.ok) throw new Error(message.reason);
    return message.answer as EntryPointAnswers[K];
  };
  const add = async (page: HandedPage, waited?: boolean) =>
    (
      await ask({
        kind: "addPages",
        pages: [page],
        ...(waited !== undefined && { waited }),
      })
    ).pages[0]!;
  return {
    ...{ disk, storage, session, wantPreviews, target, said },
    ...{ board, buy, later, post, answerOf, ask, add },
  };
}

const page = (id: string, fields: Partial<HandedPage> = {}): HandedPage => ({
  id,
  targetUrl: `https://shop.example/${id}`,
  pile: MY_PILE_ID,
  preview: { title: id, site: "Shop", fetchedAt: NOW },
  ...fields,
});

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the entry point's messages (§18.1)", () => {
  it("takes them only from its own window and origin", async () => {
    const { target } = await setup();
    await settle();
    target.sent.length = 0;
    const data = {
      sortpile: "request",
      version: ENTRY_POINT_VERSION,
      id: "q",
      question: { kind: "boards" },
    };
    target.receive({ data, source: {}, origin: ORIGIN });
    target.receive({ data, source: null, origin: ORIGIN });
    target.receive({ data, source: target, origin: "https://other.example" });
    await settle();
    expect(target.sent).toEqual([]);
    target.receive({ data, source: target, origin: ORIGIN });
    await settle();
    expect(target.sent).toHaveLength(1);
  });

  it("answers a version or a question it doesn't know", async () => {
    const { post, answerOf } = await setup();
    const newer = post({ kind: "hello" }, ENTRY_POINT_VERSION + 1);
    const unknown = post({ kind: "settings" });
    await settle();
    expect(answerOf(newer)).toEqual({
      sortpile: "answer",
      version: ENTRY_POINT_VERSION,
      id: newer,
      ok: false,
      reason: "version",
    });
    expect(answerOf(unknown)).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("what it can be asked (§18.2)", () => {
  it("gives the Boards with their Lists in order, and the User tags", async () => {
    const { session, ask, board, buy, later } = await setup();
    const other = session.createBoard("Other")!;
    session.do({ kind: "setBoardLocked", boardId: other, locked: true });
    session.do({
      kind: "moveList",
      listId: later,
      toColumnId: session.state.boards[board]!.columns[0]!.id,
      toIndex: 0,
    });
    await session.addPage({
      kind: "addPage",
      id: "p",
      targetUrl: "https://shop.example/p",
      userTags: ["home"],
    });
    expect(await ask({ kind: "boards" })).toEqual({
      boards: [
        {
          id: board,
          name: "Shopping",
          locked: false,
          lists: [
            { id: later, title: "Later" },
            { id: buy, title: "Buy" },
          ],
        },
        { id: other, name: "Other", locked: true, lists: [] },
      ],
      userTags: ["home"],
      piles: [{ id: MY_PILE_ID, name: "My pile" }],
    });
  });

  it("gives the Own piles in the panel's order, and the defaults among them", async () => {
    const { session, ask, board } = await setup();
    const pile = (name: string) =>
      session.do({ kind: "createPile", name })!.createdIds[0] as Id;
    const [articles, games] = [pile("Articles"), pile("Games")];
    session.do({
      kind: "addSource",
      source: { name: "Shop", kind: "text-file", type: "mixed", config: {} },
      rows: [],
    });
    session.do({ kind: "reorderPiles", pileId: games, toIndex: 0 });
    session.do({ kind: "setDefaultPile", pileId: articles });
    session.do({ kind: "setBoardDefaultPile", boardId: board, pileId: games });
    const answer = await ask({ kind: "boards" });
    expect(answer.piles).toEqual([
      { id: games, name: "Games" },
      { id: MY_PILE_ID, name: "My pile" },
      { id: articles, name: "Articles" },
    ]);
    expect(answer.defaultPileId).toBe(articles);
    expect(answer.boards[0]!.defaultPileId).toBe(games);
  });

  it("gives the Cards that hold a URL", async () => {
    const { add, ask, board, buy } = await setup();
    await add(page("lamp", { destination: { listId: buy } }));
    const placed = (targetUrl: string) => ask({ kind: "placed", targetUrl });
    expect(
      await placed("https://shop.example/lamp?utm_source=mail"),
    ).toMatchObject({
      cards: [{ boardId: board, listId: buy, listTitle: "Buy" }],
    });
    expect(await placed("https://shop.example/desk")).toEqual({ cards: [] });
  });
});

describe("adding pages (§18.3, §18.9)", () => {
  it("takes them only once it is ready, and says when", async () => {
    let begin = () => {};
    const ready = new Promise<void>((resolve) => (begin = resolve));
    const { target, session, post, answerOf, ask } = await setup({ ready });
    expect(await ask({ kind: "hello" })).toEqual({ ready: false });
    const id = post({ kind: "addPages", pages: [page("lamp")] });
    await settle();
    expect(answerOf(id)).toBeUndefined();
    expect(session.state.items).toEqual({});
    begin();
    await settle();
    expect(answerOf(id)).toMatchObject({ ok: true });
    expect(target.sent).toContainEqual({
      sortpile: "ready",
      version: ENTRY_POINT_VERSION,
    });
    expect(await ask({ kind: "hello" })).toEqual({ ready: true });
  });

  it("waits while a download is held back", async () => {
    let release = () => {};
    let held = Promise.resolve();
    const { post, answerOf, session } = await setup({ free: () => held });
    await settle();
    held = new Promise((resolve) => (release = resolve));
    const id = post({ kind: "addPages", pages: [page("lamp")] });
    await settle();
    expect(answerOf(id)).toBeUndefined();
    expect(session.state.items).toEqual({});
    release();
    await settle();
    expect(answerOf(id)).toMatchObject({ ok: true });
  });

  it("answers once the page is stored, and asks for its preview", async () => {
    const { add, storage, buy, wantPreviews } = await setup();
    const write = storage.write.bind(storage);
    let finish = () => {};
    vi.spyOn(storage, "write").mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return write(...args);
    });
    let answered = false;
    const adding = add(page("lamp", { destination: { listId: buy } }));
    void adding.then(() => (answered = true));
    await settle();
    expect(answered).toBe(false);
    finish();
    expect(await adding).toEqual({
      stored: true,
      listTitle: "Buy",
      outcome: {
        kind: "list",
        listId: buy,
        item: { itemId: "lamp", change: "added" },
      },
    });
    expect((await storage.load()).items["lamp"]).toBeDefined();
    // An Item that the page updates keeps its Metadata URL, and is asked for all the same.
    vi.restoreAllMocks();
    wantPreviews.mockClear();
    await add(page("again", { targetUrl: page("lamp").targetUrl, note: "n" }));
    expect(wantPreviews).toHaveBeenCalledWith(["lamp"]);
  });

  it("adds a page handed over twice once, and the others of a message with a wrong page", async () => {
    const { ask, add, session } = await setup();
    await add(page("lamp"));
    const { pages } = await ask({
      kind: "addPages",
      pages: [page("lamp"), page("a b"), page("desk")],
    });
    expect(pages).toMatchObject([
      { stored: true, outcome: { kind: "repeated" } },
      { stored: false, reason: "invalid" },
      { stored: true, outcome: { kind: "my-pile" } },
    ]);
    expect(Object.keys(session.state.items)).toEqual(["lamp", "desk"]);
  });

  it("loses nothing that another tab changed, and adds no page twice", async () => {
    const { add, disk, session, buy } = await setup();
    await add(page("desk"));
    const other = new MemoryStorage(undefined, disk);
    const tab = new Session(await other.load(), other, {
      newId: sequentialIds("other"),
      now: () => NOW,
    });
    const handOver = ({ id, targetUrl, destination }: HandedPage) =>
      tab.addPage({
        kind: "addPage",
        id,
        targetUrl,
        ...(destination !== undefined && { destination }),
      });
    const destination = { listId: buy };
    const lamp = page("lamp", { destination });
    // My pile has this one already, so its new id is stored nowhere.
    const desk = page("again", {
      targetUrl: page("desk").targetUrl,
      destination,
    });
    await handOver(lamp);
    await handOver(desk);
    expect(await add(lamp)).toMatchObject({ outcome: { kind: "repeated" } });
    expect(await add(desk)).toMatchObject({
      outcome: { kind: "already-placed" },
    });
    await add(page("chair", { destination }));
    expect(session.state.lists[buy]!.cardIds).toHaveLength(3);
    expect(() => fromBackup(toBackup(disk.state))).not.toThrow();
  });

  it("answers as not stored when the data can't be read", async () => {
    const { add, storage } = await setup();
    vi.spyOn(storage, "isCurrent").mockRejectedValue(new Error("closed"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await add(page("lamp"))).toMatchObject({ stored: false });
    log.mockRestore();
  });

  it("dates nothing later than now", async () => {
    const { add, session } = await setup();
    const price = { amount: 1, currency: "EUR", fetchedAt: NOW * 9 };
    await add(
      page("lamp", {
        preview: { title: "Lamp", site: "", price, fetchedAt: NOW * 9 },
      }),
    );
    expect(session.state.items["lamp"]!.preview).toMatchObject({
      fetchedAt: NOW,
      price: { fetchedAt: NOW },
    });
  });

  it("answers as not stored, with no error, when another tab's change came in between", async () => {
    const { add, disk, storage, session, buy } = await setup();
    await settle();
    disk.version = "another tab's";
    // As it was when the app looked.
    vi.spyOn(storage, "isCurrent").mockResolvedValueOnce(true);
    expect(await add(page("lamp", { destination: { listId: buy } }))).toEqual({
      stored: false,
      reason: "not-stored",
    });
    await settle();
    expect(session.error).toBeNull();
    expect(session.state.items).toEqual({});
    // Handed over again, it is stored in the new data.
    expect(await add(page("lamp"))).toMatchObject({ stored: true });
  });

  it("doesn't take a page for stored because an earlier try showed it", async () => {
    const { add, storage, session } = await setup();
    vi.spyOn(storage, "write").mockRejectedValueOnce(
      new Error("Quota exceeded"),
    );
    expect(await add(page("lamp"))).toMatchObject({ stored: false });
    expect(session.error).toMatch(/Quota exceeded/);
    expect(await add(page("lamp"))).toMatchObject({
      stored: true,
      outcome: { item: { change: "added" } },
    });
  });
});

describe("a page while what is shown isn't stored", () => {
  it("isn't taken until the data is loaded again", async () => {
    const { add, storage, session } = await setup();
    await settle();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(storage, "write").mockRejectedValueOnce(new Error("closed"));
    const load = vi
      .spyOn(storage, "load")
      .mockRejectedValueOnce(new Error("closed"));
    expect(await add(page("lamp"))).toMatchObject({ stored: false });
    expect(await add(page("lamp"))).toMatchObject({ stored: false });
    expect(session.error).toMatch(/could not load its data again/);
    load.mockRestore();
    await session.reload();
    expect(await add(page("lamp"))).toMatchObject({ stored: true });
    log.mockRestore();
  });
});

describe("moving a Card (§18.6)", () => {
  it("moves it to a List or a new one, and says why it can't", async () => {
    const { add, ask, session, board, buy, later } = await setup();
    await add(page("lamp", { destination: { listId: buy } }));
    const [cardId] = session.state.lists[buy]!.cardIds as [Id];
    const move = (destination: object, id = cardId) =>
      ask({
        kind: "moveCard",
        cardId: id,
        destination: destination as { listId: Id },
      });
    expect(await move({ listId: later })).toEqual({ moved: true });
    expect(session.state.lists[later]!.cardIds).toEqual([cardId]);
    expect(await move({ boardId: board, newListTitle: "New" })).toEqual({
      moved: true,
    });
    expect(
      session.state.lists[session.state.cards[cardId]!.listId]!.title,
    ).toBe("New");

    const other = session.createBoard("Other")!;
    const gone = { moved: false, reason: "gone" };
    expect(await move({ boardId: other, newListTitle: "New" })).toEqual(gone);
    expect(await move({ listId: "none" })).toEqual(gone);
    expect(await move({ listId: later }, "none")).toEqual(gone);
    session.do({ kind: "setBoardLocked", boardId: board, locked: true });
    expect(await move({ listId: later })).toEqual({
      moved: false,
      reason: "locked",
    });
    expect(session.error).toBeNull();
  });
});

describe("moving a Card that another tab changed", () => {
  it("reads the Board as that tab left it", async () => {
    const { add, ask, disk, session, board, buy, later } = await setup();
    await add(page("lamp", { destination: { listId: buy } }));
    const cardId = session.state.lists[buy]!.cardIds[0]!;
    const other = new MemoryStorage(undefined, disk);
    const tab = new Session(await other.load(), other, {
      newId: sequentialIds("other"),
      now: () => NOW,
    });
    tab.do({ kind: "setBoardLocked", boardId: board, locked: true });
    expect(
      await ask({ kind: "moveCard", cardId, destination: { listId: later } }),
    ).toEqual({ moved: false, reason: "locked" });
  });
});

describe("pages that waited (§18.8)", () => {
  it("says nothing when they went as asked, or when they didn't wait", async () => {
    const { add, buy, said } = await setup();
    await add(page("lamp", { destination: { listId: buy } }), true);
    await add(page("lamp-2", { targetUrl: page("lamp").targetUrl }), true);
    await add(page("desk", { destination: { listId: "gone" } }));
    expect(said).toEqual([]);
  });

  it("names the one page that didn't, and what was lost", async () => {
    const { add, buy, later, said } = await setup();
    await add(page("lamp", { destination: { listId: buy } }));
    const { targetUrl } = page("lamp");
    const again = { targetUrl, destination: { listId: later } };
    await add(page("two", again), true);
    await add(page("three", { ...again, note: "For the desk" }), true);
    await add(page("desk", { destination: { listId: "gone" } }), true);
    expect(said).toEqual([
      "lamp was already on Shopping, in Buy.",
      "lamp was already on Shopping, in Buy. Its note was not kept.",
      "desk is in My pile but got no Card, because its List or Board is gone.",
    ]);
  });

  it("says that all was lost when My pile doesn't have the page either", async () => {
    const { add, session, buy, said } = await setup();
    session.do({
      kind: "addSource",
      source: { name: "Shop", kind: "text-file", type: "mixed", config: {} },
      rows: [{ targetUrl: page("lamp").targetUrl }],
    });
    const itemId = Object.keys(session.state.items)[0]!;
    session.do({ kind: "placeItem", itemId, listId: buy, index: 0 });
    const destination = { listId: buy };
    const { targetUrl } = page("lamp");
    await add(
      page("two", { targetUrl, destination, userTags: ["home"] }),
      true,
    );
    expect(said).toEqual([
      expect.stringMatching(
        /in Buy\. What you typed for it was not kept\.$/,
      ) as string,
    ]);
  });

  it("names a page My pile had by its title, and says nothing of one handed over again", async () => {
    const { add, buy, said } = await setup();
    await add(page("desk"));
    const { targetUrl } = page("desk");
    await add(
      page("two", { targetUrl, destination: { listId: "gone" } }),
      true,
    );
    expect(said).toEqual([
      "desk is in My pile but got no Card, because its List or Board is gone.",
    ]);
    said.length = 0;
    const late = page("three", {
      targetUrl,
      destination: { listId: buy },
      note: "n",
    });
    await add(late);
    await add(late, true);
    expect(said).toEqual([]);
    // Unless the first one didn't go as asked, which nobody was told: that is said, once.
    const refused = page("four", {
      targetUrl,
      destination: { listId: "gone" },
      note: "n",
    });
    await add(refused);
    await add(refused, true);
    await add(refused, true);
    expect(said).toEqual([
      "desk is in My pile but got no Card, because its List or Board is gone. Its note was not kept.",
    ]);
  });

  it("names the Own pile that holds the page, or says your Piles for several", async () => {
    const { ask, add, session, said } = await setup();
    const articles = session.do({ kind: "createPile", name: "Articles" })!
      .createdIds[0] as Id;
    const destination = { listId: "gone" };
    await add(page("desk", { pile: articles }));
    // Another Pile than the one that has it: the Item stays there.
    const { targetUrl } = page("desk");
    await add(page("two", { targetUrl, destination }), true);
    session.do({ kind: "setDefaultPile", pileId: articles });
    await ask({
      kind: "addPages",
      waited: true,
      pages: [
        page("lamp", { destination, pile: DEFAULT_PILE_ID }),
        page("chair", { destination }),
      ],
    });
    expect(said).toEqual([
      "desk is in Articles but got no Card, because its List or Board is gone.",
      "2 saved pages are in your Piles but got no Card, because their Lists or Boards are gone or locked.",
    ]);
  });

  it("counts several, in one message", async () => {
    const { ask, session, board, buy, said } = await setup();
    const destination = { listId: buy };
    await ask({
      kind: "addPages",
      pages: [page("a", { destination }), page("b", { destination })],
    });
    session.do({ kind: "setBoardLocked", boardId: board, locked: true });
    await ask({
      kind: "addPages",
      waited: true,
      pages: [
        page("a2", { targetUrl: page("a").targetUrl, destination }),
        page("b2", { targetUrl: page("b").targetUrl, destination, note: "n" }),
        page("c", { destination }),
      ],
    });
    expect(said).toEqual([
      "2 saved pages were already on their Boards. c is in My pile but got no Card, because its Board is locked. 1 note was not kept.",
    ]);
  });
});
