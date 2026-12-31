import { describe, expect, it } from "vitest";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { boardListIds } from "../model/columns.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { itemTitle } from "../model/item.ts";
import { emptyState, type State } from "../model/state.ts";
import type { Id, Preview } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { AddPageOperation, Operation } from "./operation.ts";
import { pageOutcome } from "./pages.ts";

const lamp = "https://shop.example/lamp";
const read: Preview = {
  title: "Lamp",
  site: "Shop",
  imageUrl: "https://shop.example/lamp.png",
  price: { amount: 1000, currency: "EUR", fetchedAt: 5 },
  fetchedAt: 5,
};

const page = (fields: Partial<AddPageOperation> = {}): AddPageOperation => ({
  kind: "addPage",
  id: "page",
  targetUrl: lamp,
  preview: read,
  ...fields,
});

/** A Board "Shopping" with the List "Buy", which holds "Milk", and a second Board "Other" without Lists. */
function setup() {
  let time = 1000;
  const ctx: Context = { newId: sequentialIds(), now: () => ++time };
  const history = new History(emptyState(), ctx);
  const step = (op: Operation) => history.do(op).createdIds;
  const [board] = step({ kind: "createBoard", name: "Shopping" }) as [Id];
  const [buy] = step({ kind: "addList", boardId: board, title: "Buy" }) as [Id];
  const [other] = step({ kind: "createBoard", name: "Other" }) as [Id];
  step({ kind: "addItemsFromLines", text: "Milk", listId: buy });
  /** Applies the operation, and gives what was said of it beforehand with what it did. */
  const add = (op: AddPageOperation) => {
    const before = history.state;
    const outcome = pageOutcome(before, op);
    return { before, outcome, ...history.do(op) };
  };
  return { history, step, add, board, buy, other };
}

const titles = (state: State, listId: Id) =>
  state.lists[listId]!.cardIds.map((id) =>
    itemTitle(state.items[state.cards[id]!.itemId]!),
  );

describe("addPage (§18.3)", () => {
  it("adds the Item with the id it is given, and a Card at the end of the List", () => {
    const { add, history, buy } = setup();
    const { before, outcome, state, createdIds } = add(
      page({ destination: { listId: buy }, note: "for the hall" }),
    );
    expect(outcome).toEqual({ kind: "list", listId: buy });
    expect(titles(state, buy)).toEqual(["Milk", "Lamp"]);
    expect(createdIds).toEqual(["page", state.lists[buy]!.cardIds[1]]);
    expect(state.items["page"]).toMatchObject({
      targetUrl: lamp,
      metadataMode: "target",
      preview: read,
      inMyPile: true,
    });
    expect(state.cards[createdIds[1]!]!.note).toBe("for the hall");
    expect(fromBackup(toBackup(state))).toEqual(state);
    history.undo();
    expect(history.state).toEqual(before);
    history.redo();
    expect(history.state).toEqual(state);
  });

  it("puts it in My pile alone when no destination is given", () => {
    const { add } = setup();
    const { before, outcome, state } = add(page({ note: "dropped" }));
    expect(outcome).toEqual({ kind: "my-pile" });
    expect(state.items["page"]!.inMyPile).toBe(true);
    expect(state.cards).toBe(before.cards);
  });

  it("makes a new List in a Column of its own, all undone at once", () => {
    const { add, history, board, buy } = setup();
    const { before, outcome, state } = add(
      page({ destination: { boardId: board, newListTitle: "Home" } }),
    );
    expect(outcome).toEqual({
      kind: "new-list",
      boardId: board,
      title: "Home",
    });
    const listIds = boardListIds(state.boards[board]!);
    expect(listIds).toHaveLength(2);
    expect(listIds[0]).toBe(buy);
    expect(state.boards[board]!.columns[1]!.listIds).toEqual([listIds[1]]);
    expect(state.lists[listIds[1]!]!.title).toBe("Home");
    expect(titles(state, listIds[1]!)).toEqual(["Lamp"]);
    history.undo();
    expect(history.state).toEqual(before);
  });

  it("adds a page handed over twice once, wherever it went and whatever it says now", () => {
    const { add, buy } = setup();
    const { state } = add(page());
    const again = add(
      page({ targetUrl: "https://b.example/", destination: { listId: buy } }),
    );
    expect(again.outcome).toEqual({ kind: "repeated" });
    expect(again.changed).toBe(false);
    expect(again.state).toEqual(state);
  });

  it("refuses an address that isn't http(s)", () => {
    const { add } = setup();
    expect(() => add(page({ targetUrl: "about:blank" }))).toThrow(
      OperationError,
    );
  });

  it("works in a batch, where a page sees the ones before it", () => {
    const { history, buy } = setup();
    const destination = { listId: buy };
    const { state } = history.do({
      kind: "batch",
      operations: ["a", "b", "c"].map((id) =>
        page({
          id,
          destination,
          targetUrl: `${lamp}?${id === "a" ? "a" : "b"}`,
        }),
      ),
    });
    expect(Object.keys(state.items)).toEqual(
      expect.arrayContaining(["a", "b"]),
    );
    expect(state.items["c"]).toBeUndefined();
  });
});

describe("what the user typed for a page (§18.4)", () => {
  it("is kept over what the page gave", () => {
    const { add } = setup();
    const item = add(
      page({
        type: "other",
        pageType: "Product",
        manualPreview: { title: "My lamp" },
        manualPrice: { amount: 500, currency: "RON" },
        userTags: [" home ", "Home", "light"],
      }),
    ).state.items["page"]!;
    expect(item).toMatchObject({
      type: "other",
      manualPreview: { title: "My lamp", imageUrl: read.imageUrl },
      manualPrice: { amount: 500, currency: "RON", fetchedAt: item.createdAt },
      userTags: ["home", "light"],
      preview: read,
    });
    expect(item.pageType).toBeUndefined();
  });

  it("without a Type, takes the URL's, then the page's, then the user's mapping, or shows the chip", () => {
    const { add, history } = setup();
    history.replaceState({
      ...history.state,
      settings: {
        ...history.state.settings,
        typeMappings: { Recipe: "other" },
      },
    });
    const typed = (id: Id, pageType: string, targetUrl = `${lamp}/${id}`) => {
      const { type, pageType: chip } = add(page({ id, pageType, targetUrl }))
        .state.items[id]!;
      return [type, chip];
    };
    const steam = "https://store.steampowered.com/app/620/";
    expect(typed("a", "Product", steam)).toEqual(["game", undefined]);
    expect(typed("b", "Movie")).toEqual(["film", undefined]);
    expect(typed("c", "Recipe")).toEqual(["other", undefined]);
    expect(typed("d", "Event")).toEqual([undefined, "Event"]);
  });
});

describe("what a page gave (§18.5)", () => {
  const placeholder = { ...read, fetchedAt: 0 };
  const added = (fields: Partial<AddPageOperation>) =>
    setup().add(page(fields)).state.items["page"]!;

  it("gives a page no lookup knows its title and image as typed, and the rest as fetched", () => {
    const item = added({});
    expect(item.manualPreview).toEqual({
      title: "Lamp",
      imageUrl: read.imageUrl,
    });
    expect(item.preview).toEqual(read);
    expect(item.manualPrice).toBeUndefined();
  });

  it("puts the image the user picked over the page's, and keeps the page's title", () => {
    const imageUrl = "https://shop.example/other.png";
    expect(
      added({ manualPreview: { title: "", imageUrl } }).manualPreview,
    ).toEqual({ title: "Lamp", imageUrl });
  });

  it("holds a known service's or a Letterboxd or IMDb page's only until its lookup answers", () => {
    for (const [targetUrl, metadataMode] of [
      ["https://store.steampowered.com/app/620/", "target"],
      ["https://letterboxd.com/film/arrival-2016/", "catalog"],
      ["https://www.imdb.com/title/tt2543164/", "catalog"],
    ] as const) {
      const item = added({ targetUrl });
      expect(item.preview).toEqual(placeholder);
      expect(item.metadataMode).toBe(metadataMode);
      expect(item.manualPreview).toBeUndefined();
      expect(
        added({ targetUrl, manualPreview: { title: "Mine" } }).manualPreview,
      ).toEqual({ title: "Mine" });
    }
  });

  it("keeps a Humble page's title, and has its Price asked at once", () => {
    const item = added({
      targetUrl: "https://www.humblebundle.com/store/hades",
    });
    expect(item.preview).toEqual(placeholder);
    expect(item.manualPreview?.title).toBe("Lamp");
  });

  it("keeps none with nothing to show, so that the page is fetched", () => {
    const item = added({ preview: { title: " ", site: "Shop", fetchedAt: 5 } });
    expect(item).not.toHaveProperty("preview");
    expect(item).not.toHaveProperty("manualPreview");
    expect(added({ preview: undefined as never }).preview).toBeUndefined();
  });
});

describe("a page the destination doesn't take (§18.6, §18.7)", () => {
  it("adds nothing when the URL is Placed on the Board, and names the List that holds it", () => {
    const { add, step, board, buy } = setup();
    const [, card] = step({
      kind: "addItemsFromLines",
      text: `${lamp}/?utm_source=x`,
      listId: buy,
    });
    for (const destination of [
      { listId: buy },
      { boardId: board, newListTitle: "Home" },
    ]) {
      const { outcome, changed } = add(page({ destination }));
      expect(outcome).toEqual({
        kind: "already-placed",
        cardId: card,
        listId: buy,
      });
      expect(changed).toBe(false);
    }
  });

  it("counts a Duplicate by catalog entry too", () => {
    const { add, step, history, buy } = setup();
    const [placed, card] = step({
      kind: "addItemsFromLines",
      text: "https://a.example/",
      listId: buy,
    }) as [Id, Id];
    const [duplicate] = step({ kind: "addItemsFromLines", text: lamp }) as [Id];
    const catalogEntry = { catalog: "igdb", id: "1", url: "u" } as const;
    const { items } = history.state;
    history.replaceState({
      ...history.state,
      items: {
        ...items,
        [placed]: { ...items[placed]!, catalogEntry },
        [duplicate]: { ...items[duplicate]!, catalogEntry },
      },
    });
    expect(add(page({ destination: { listId: buy } })).outcome).toEqual({
      kind: "already-placed",
      cardId: card,
      listId: buy,
    });
  });

  it("adds a page that is only on another Board, or only in My pile", () => {
    const { add, step, other, buy } = setup();
    step({ kind: "addItemsFromLines", text: lamp });
    const [there] = step({ kind: "addList", boardId: other, title: "T" }) as [
      Id,
    ];
    add(page({ id: "a", destination: { listId: there } }));
    // Now a Duplicate of the first is Placed on "Other" only.
    const { outcome } = add(page({ id: "b", destination: { listId: buy } }));
    expect(outcome).toEqual({ kind: "list", listId: buy });
  });

  it("goes to My pile without a Card when the List or the Board is gone", () => {
    const { add, step, buy, other } = setup();
    step({ kind: "deleteList", listId: buy });
    step({ kind: "deleteBoard", boardId: other });
    const refused = { kind: "my-pile", refused: "gone" };
    const list = add(page({ id: "a", destination: { listId: buy } }));
    expect(list.outcome).toEqual(refused);
    expect(list.state.items["a"]!.inMyPile).toBe(true);
    expect(Object.keys(list.state.cards)).toHaveLength(0);
    const board = add(
      page({ id: "b", destination: { boardId: other, newListTitle: "New" } }),
    );
    expect(board.outcome).toEqual(refused);
    expect(board.state.lists).toBe(board.before.lists);
  });

  it("goes to My pile without a Card when the Board is locked", () => {
    const { add, step, board, buy } = setup();
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    for (const [id, destination] of [
      ["a", { listId: buy }],
      ["b", { boardId: board, newListTitle: "New" }],
    ] as const) {
      const { before, outcome, state } = add(page({ id, destination }));
      expect(outcome).toEqual({ kind: "my-pile", refused: "locked" });
      expect(state.items[id]!.inMyPile).toBe(true);
      expect(state.boards).toBe(before.boards);
      expect(state.cards).toBe(before.cards);
    }
  });

  it("says a page already on a locked Board is there", () => {
    const { add, step, board, buy } = setup();
    step({ kind: "addItemsFromLines", text: lamp, listId: buy });
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    const { outcome, changed } = add(page({ destination: { listId: buy } }));
    expect(outcome.kind).toBe("already-placed");
    expect(changed).toBe(false);
  });
});
