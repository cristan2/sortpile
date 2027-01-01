import { describe, expect, it } from "vitest";
import { NEVER_FETCHED } from "./sources.ts";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { boardListIds } from "../model/columns.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { itemPreview, itemTitle } from "../model/item.ts";
import { emptyState, type State } from "../model/state.ts";
import type { Id, Item, Preview } from "../model/types.ts";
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

/** What an outcome says of the new Item of `page()`. */
const added = { itemId: "page", change: "added" };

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
    expect(outcome).toEqual({ kind: "list", listId: buy, item: added });
    expect(titles(state, buy)).toEqual(["Milk", "Lamp"]);
    expect(createdIds).toEqual(["page", state.lists[buy]!.cardIds[1]]);
    expect(state.items["page"]).toMatchObject({
      targetUrl: lamp,
      metadataMode: "target",
      preview: read,
      ownPileId: "my-pile",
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
    expect(outcome).toEqual({ kind: "my-pile", item: added });
    expect(state.items["page"]!.ownPileId).toBe("my-pile");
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
      item: added,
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
  const placeholder = { ...read, fetchedAt: NEVER_FETCHED };
  const itemOf = (fields: Partial<AddPageOperation>) =>
    setup().add(page(fields)).state.items["page"]!;

  it("gives a page no lookup knows its title and image as typed, and the rest as fetched", () => {
    const item = itemOf({});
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
      itemOf({ manualPreview: { title: "", imageUrl } }).manualPreview,
    ).toEqual({ title: "Lamp", imageUrl });
  });

  it("holds a known service's or a Letterboxd or IMDb page's only until its lookup answers", () => {
    for (const [targetUrl, metadataMode] of [
      ["https://store.steampowered.com/app/620/", "target"],
      ["https://letterboxd.com/film/arrival-2016/", "catalog"],
      ["https://www.imdb.com/title/tt2543164/", "catalog"],
    ] as const) {
      const item = itemOf({ targetUrl });
      expect(item.preview).toEqual(placeholder);
      expect(item.metadataMode).toBe(metadataMode);
      expect(item.manualPreview).toBeUndefined();
      expect(
        itemOf({ targetUrl, manualPreview: { title: "Mine" } }).manualPreview,
      ).toEqual({ title: "Mine" });
    }
  });

  it("keeps a Humble page's title, and has its Price asked at once", () => {
    const item = itemOf({
      targetUrl: "https://www.humblebundle.com/store/hades",
    });
    expect(item.preview).toEqual(placeholder);
    expect(item.manualPreview?.title).toBe("Lamp");
  });

  it("keeps none with nothing to show, so that the page is fetched", () => {
    const item = itemOf({
      preview: { title: " ", site: "Shop", fetchedAt: 5 },
    });
    expect(item).not.toHaveProperty("preview");
    expect(item).not.toHaveProperty("manualPreview");
  });
});

describe("a page the destination doesn't take (§18.6, §18.7)", () => {
  it("adds no Card when the URL is Placed on the Board, and names the List that holds it", () => {
    const { add, step, board, buy } = setup();
    const [itemId, card] = step({
      kind: "addItemsFromLines",
      text: `${lamp}/?utm_source=x`,
      listId: buy,
    });
    for (const destination of [
      { listId: buy },
      { boardId: board, newListTitle: "Home" },
    ]) {
      const { before, outcome, state } = add(page({ destination }));
      expect(outcome).toMatchObject({
        kind: "already-placed",
        cardId: card,
        listId: buy,
        item: { itemId },
      });
      expect(state.cards).toBe(before.cards);
      expect(state.lists).toBe(before.lists);
      expect(state.items["page"]).toBeUndefined();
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
      item: { itemId: duplicate, change: "updated" },
    });
  });

  it("goes to My pile without a Card when the List or the Board is gone", () => {
    const { add, step, buy, other } = setup();
    step({ kind: "deleteList", listId: buy, keepItems: true });
    step({ kind: "deleteBoard", boardId: other });
    const refused = (item: unknown) => ({
      kind: "my-pile",
      refused: "gone",
      item,
    });
    const list = add(page({ id: "a", destination: { listId: buy } }));
    expect(list.outcome).toEqual(refused({ itemId: "a", change: "added" }));
    expect(list.state.items["a"]!.ownPileId).toBe("my-pile");
    expect(Object.keys(list.state.cards)).toHaveLength(0);
    const board = add(
      page({ id: "b", destination: { boardId: other, newListTitle: "New" } }),
    );
    expect(board.outcome).toEqual(
      refused({ itemId: "a", change: "unchanged" }),
    );
    expect(board.state.lists).toBe(board.before.lists);
  });

  it("goes to My pile without a Card when the Board is locked", () => {
    const { add, step, board, buy } = setup();
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    for (const [id, destination] of [
      ["a", { listId: buy }],
      ["b", { boardId: board, newListTitle: "New" }],
    ] as const) {
      const targetUrl = `${lamp}/${id}`;
      const { before, outcome, state } = add(
        page({ id, destination, targetUrl }),
      );
      expect(outcome).toEqual({
        kind: "my-pile",
        refused: "locked",
        item: { itemId: id, change: "added" },
      });
      expect(state.items[id]!.ownPileId).toBe("my-pile");
      expect(state.boards).toBe(before.boards);
      expect(state.cards).toBe(before.cards);
    }
  });

  it("says a page already on a locked Board is there", () => {
    const { add, step, board, buy } = setup();
    step({ kind: "addItemsFromLines", text: lamp, listId: buy });
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    const { before, outcome, state } = add(
      page({ destination: { listId: buy } }),
    );
    expect(outcome.kind).toBe("already-placed");
    expect(state.cards).toBe(before.cards);
    expect(Object.keys(state.items)).toEqual(Object.keys(before.items));
  });
});

describe("a page My pile has already (§18.6)", () => {
  const price = { amount: 800, currency: "EUR", fetchedAt: 9 };
  const later: Preview = {
    ...read,
    title: "Lamp, now cheaper",
    description: "Bright",
    price,
    fetchedAt: 9,
  };
  const again = (fields: Partial<AddPageOperation> = {}) =>
    page({ id: "again", preview: later, ...fields });
  /** The state with one Item changed, as a fetch or a Source would. */
  const change = (
    history: History,
    id: Id,
    fields: Pick<Item, "preview" | "manualPreview" | "catalogEntry">,
  ) => {
    const { items } = history.state;
    history.replaceState({
      ...history.state,
      items: { ...items, [id]: { ...items[id]!, ...fields } },
    });
  };

  it("updates its Item's Price and details, and undo puts the old ones back", () => {
    const { add, history } = setup();
    const first = add(page()).state;
    const { outcome, state, createdIds } = add(
      again({ targetUrl: `${lamp}/?utm_source=x` }),
    );
    expect(outcome).toEqual({
      kind: "my-pile",
      item: { itemId: "page", change: "updated" },
    });
    expect(createdIds).toEqual([]);
    expect(Object.keys(state.items)).toEqual(Object.keys(first.items));
    expect(state.items["page"]).toMatchObject({
      targetUrl: lamp,
      preview: later,
      manualPreview: { title: "Lamp", imageUrl: read.imageUrl },
    });
    history.undo();
    expect(history.state).toEqual(first);
  });

  it("gives that Item a Card on a List or a second Board, with the note", () => {
    const { add, history, buy, other } = setup();
    add(page());
    const { before, outcome, state, createdIds } = add(
      again({ destination: { listId: buy }, note: "hall" }),
    );
    expect(outcome).toEqual({
      kind: "list",
      listId: buy,
      item: { itemId: "page", change: "updated" },
    });
    expect(createdIds).toHaveLength(1);
    expect(state.cards[createdIds[0]!]).toMatchObject({
      itemId: "page",
      note: "hall",
    });
    history.undo();
    expect(history.state).toEqual(before);
    history.redo();
    const second = add(
      again({
        id: "third",
        destination: { boardId: other, newListTitle: "New" },
      }),
    );
    expect(second.outcome.kind).toBe("new-list");
    expect(
      Object.values(second.state.cards).filter((c) => c.itemId === "page"),
    ).toHaveLength(2);
    expect(second.state.items["third"]).toBeUndefined();
  });

  it("updates it on the same Board too, and leaves its Card and note alone", () => {
    const { add, buy } = setup();
    const destination = { listId: buy };
    add(page({ destination, note: "old" }));
    const { before, outcome, state } = add(again({ destination, note: "new" }));
    expect(outcome).toMatchObject({
      kind: "already-placed",
      item: { itemId: "page", change: "updated" },
    });
    expect(state.items["page"]!.preview).toEqual(later);
    expect(state.cards).toBe(before.cards);
  });

  it("changes a title or an image only when the user typed another, and adds what else they typed", () => {
    const { add } = setup();
    add(page({ manualPreview: { title: "Mine" }, userTags: ["home"] }));
    expect(add(again()).state.items["page"]!.manualPreview).toEqual({
      title: "Mine",
      imageUrl: read.imageUrl,
    });
    const item = add(
      again({
        id: "third",
        type: "product",
        manualPreview: { title: "Yours" },
        manualPrice: { amount: 1, currency: "RON" },
        userTags: ["Home", "light"],
      }),
    ).state.items["page"]!;
    expect(item).toMatchObject({
      type: "product",
      manualPreview: { title: "Yours", imageUrl: read.imageUrl },
      manualPrice: { amount: 1, currency: "RON" },
      userTags: ["home", "light"],
    });
  });

  it("gives a pasted link the page's title and image, and keeps its Type", () => {
    const { add, step } = setup();
    const [id] = step({ kind: "addItemsFromLines", text: lamp }) as [Id];
    step({ kind: "editItem", itemId: id, type: "other" });
    expect(add(again({ pageType: "Product" })).state.items[id]).toMatchObject({
      type: "other",
      manualPreview: { title: later.title, imageUrl: read.imageUrl },
      preview: later,
    });
  });

  it("keeps the old Price when the page gives none, and anything newer than the page", () => {
    const { add, history } = setup();
    add(page());
    const { price: _price, ...unpriced } = later;
    void _price;
    expect(
      add(again({ preview: unpriced })).state.items["page"]!.preview,
    ).toEqual({ ...unpriced, price: read.price });
    // A waiting page, read before the last fetch, whose Price is still newer than the one kept.
    const fetched = { ...unpriced, title: "Sign in", fetchedAt: 20 };
    change(history, "page", { preview: { ...fetched, price: read.price! } });
    expect(add(again()).state.items["page"]!.preview).toEqual({
      ...fetched,
      price,
    });
  });

  it("takes no title or image away when the page gives none, and still takes its Price", () => {
    const { add, step, history } = setup();
    const [id] = step({ kind: "addItemsFromLines", text: lamp }) as [Id];
    change(history, id, { preview: { ...read, description: "Dim" } });
    const { imageUrl, ...noImage } = later;
    const shown = (preview: Preview) =>
      itemPreview(add(again({ preview })).state.items[id]!);
    expect(shown(noImage)).toEqual({ ...later, imageUrl });
    change(history, id, { preview: read, manualPreview: undefined as never });
    const blank = { title: "", site: "Shop", price, fetchedAt: 9 };
    expect(shown(blank)).toEqual({ ...read, price, fetchedAt: 9 });
  });

  it("leaves what a known service's lookup gave, and fills in what it lacks", () => {
    const targetUrl = "https://store.steampowered.com/app/620/";
    const { add, history } = setup();
    add(page({ targetUrl }));
    // Not answered yet: the newer page stands in.
    expect(add(again({ targetUrl })).state.items["page"]!.preview).toEqual({
      ...later,
      fetchedAt: NEVER_FETCHED,
    });
    const answer: Preview = {
      title: "Portal 2",
      site: "Steam",
      price: { amount: 975, currency: "EUR", country: "RO", fetchedAt: 6 },
      country: "RO",
      fetchedAt: 6,
    };
    change(history, "page", { preview: answer });
    const item = add(again({ targetUrl })).state.items["page"]!;
    expect(item.preview).toEqual({
      ...answer,
      imageUrl: later.imageUrl,
      description: "Bright",
    });
    expect(item.manualPreview).toBeUndefined();
  });

  it("leaves a Humble game's fetched Price, which is the Store country's", () => {
    const targetUrl = "https://www.humblebundle.com/store/hades";
    const { add, history } = setup();
    add(page({ targetUrl }));
    const answer: Preview = {
      ...read,
      title: "Hades",
      price: { amount: 5, currency: "RON", country: "RO", fetchedAt: 6 },
      country: "RO",
      fetchedAt: 6,
    };
    change(history, "page", { preview: answer });
    expect(add(again({ targetUrl })).state.items["page"]!.preview).toEqual({
      ...answer,
      description: "Bright",
    });
  });

  it("stands in for a matched film's preview until it comes, and then leaves it", () => {
    const targetUrl = "https://letterboxd.com/film/arrival-2016/";
    const { add, history } = setup();
    add(page({ targetUrl }));
    const catalogEntry = {
      catalog: "tmdb",
      id: "1",
      url: "https://www.themoviedb.org/movie/1",
    } as const;
    change(history, "page", { catalogEntry });
    const film = () => add(again({ targetUrl })).state.items["page"]!.preview;
    expect(film()).toEqual({ ...later, fetchedAt: NEVER_FETCHED });
    const { imageUrl: _none, ...answer } = { ...read, title: "Arrival" };
    void _none;
    change(history, "page", { preview: answer });
    expect(film()).toEqual(answer);
  });

  it("leaves the preview of an Item that shows another page's", () => {
    const { add, step, history } = setup();
    add(page({ manualPreview: { title: "Mine" } }));
    step({
      kind: "editItem",
      itemId: "page",
      customMetadataUrl: "https://db.example/lamp",
      metadataMode: "custom",
      manualPreview: null,
    });
    const other = { ...read, title: "From the database" };
    change(history, "page", { preview: other });
    const { outcome, state } = add(again());
    expect(outcome).toMatchObject({ item: { change: "unchanged" } });
    expect(state.items["page"]!.preview).toEqual(other);
    expect(state.items["page"]!.manualPreview).toBeUndefined();
  });

  it("never changes an Item that only a Source delivered", () => {
    const { add, step, buy } = setup();
    step({
      kind: "addSource",
      source: { kind: "fake", name: "Shop", config: {} },
      rows: [{ targetUrl: lamp }],
    });
    const { before, outcome, state } = add(again());
    const [id] = Object.keys(before.items).filter(
      (key) => before.items[key]!.targetUrl === lamp,
    ) as [Id];
    expect(outcome).toMatchObject({ item: { change: "added" } });
    expect(state.items[id]).toBe(before.items[id]);
    // With its Card on the Board and nothing in My pile, the page changes nothing at all.
    step({ kind: "deleteItem", itemId: "again" });
    step({ kind: "placeItem", listId: buy, itemId: id, index: 1 });
    const placed = add(again({ destination: { listId: buy } }));
    expect(placed.outcome).toMatchObject({ kind: "already-placed" });
    expect(placed.outcome).not.toHaveProperty("item");
    expect(placed.changed).toBe(false);
  });

  it("of several, takes the one on the Board, or else the newest", () => {
    const { add, step, buy } = setup();
    const [placed] = step({
      kind: "addItemsFromLines",
      text: lamp,
      listId: buy,
    }) as [Id];
    const [newest] = step({ kind: "addItemsFromLines", text: lamp }) as [Id];
    const itemId = (op: AddPageOperation) => {
      const { outcome } = add(op);
      return outcome.kind === "repeated" ? undefined : outcome.item?.itemId;
    };
    expect(itemId(again())).toBe(newest);
    expect(itemId(again({ destination: { listId: buy } }))).toBe(placed);
  });

  it("changes nothing the second time a page is handed over", () => {
    const { add, board } = setup();
    add(page());
    const op = again({
      destination: { boardId: board, newListTitle: "Home" },
      manualPrice: { amount: 1, currency: "RON" },
      userTags: ["home"],
    });
    const { state } = add(op);
    const twice = add(op);
    expect(twice.outcome).toMatchObject({
      kind: "already-placed",
      item: { itemId: "page", change: "unchanged" },
    });
    expect(twice.changed).toBe(false);
    expect(twice.state).toEqual(state);
  });
});

describe("moveCardToNewList (§18.6)", () => {
  it("moves the Card to a new List of its Board, undone as one", () => {
    const { history, step, board, buy } = setup();
    const before = history.state;
    const [cardId] = before.lists[buy]!.cardIds as [Id];
    const [listId] = step({
      kind: "moveCardToNewList",
      cardId,
      title: "Later",
    }) as [Id];
    expect(boardListIds(history.state.boards[board]!)).toEqual([buy, listId]);
    expect(titles(history.state, buy)).toEqual([]);
    expect(titles(history.state, listId)).toEqual(["Milk"]);
    expect(history.state.cards[cardId]!.listId).toBe(listId);
    history.undo();
    expect(history.state).toEqual(before);
  });

  it("is refused on a locked Board", () => {
    const { history, step, board, buy } = setup();
    const [cardId] = history.state.lists[buy]!.cardIds as [Id];
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    expect(() =>
      step({ kind: "moveCardToNewList", cardId, title: "Later" }),
    ).toThrow(OperationError);
  });
});
