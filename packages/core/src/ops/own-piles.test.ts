import { describe, expect, it } from "vitest";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { pileIdsInOrder } from "../model/pile-order.ts";
import { emptyState, type State } from "../model/state.ts";
import { DEFAULT_PILE_ID, MY_PILE_ID, type Id } from "../model/types.ts";
import { itemsInOtherPiles } from "../sources/rows.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { AddPageOperation, Operation } from "./operation.ts";

/** A Board with a List, and the Own pile "Articles", empty. */
function setup() {
  let time = 1;
  const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
  const history = new History(emptyState(), ctx);
  const step = (op: Operation): readonly Id[] => history.do(op).createdIds;
  const [board] = step({ kind: "createBoard", name: "Reading" }) as [Id];
  const [list] = step({ kind: "addList", boardId: board, title: "Next" }) as [
    Id,
  ];
  const [articles] = step({ kind: "createPile", name: "Articles" }) as [Id];
  const add = (text: string, pileId?: Id, listId?: Id) =>
    step({
      kind: "addItemsFromLines",
      text,
      ...(pileId !== undefined && { pileId }),
      ...(listId !== undefined && { listId }),
    })[0] as Id;
  /** The Source's id, then its Items'. */
  const source = (...texts: string[]) =>
    step({
      kind: "addSource",
      source: { kind: "fake", name: "Wishlist", config: {} },
      rows: texts.map((text) => ({ text })),
    }) as Id[];
  const pileOf = (item: Id) => history.state.items[item]?.ownPileId;
  return { history, step, board, list, articles, add, source, pileOf };
}

/** The State with an Item put in another Own pile, as a move between them leaves it. */
const moved = (state: State, item: Id, ownPileId: Id): State => ({
  ...state,
  items: { ...state.items, [item]: { ...state.items[item]!, ownPileId } },
});

describe("Own piles (§4.9)", () => {
  it("are made with a name and renamed, and undone", () => {
    const { history, step, articles } = setup();
    expect(history.state.piles[articles]!.name).toBe("Articles");
    step({ kind: "renamePile", pileId: articles, name: "Essays" });
    expect(history.state.piles[articles]!.name).toBe("Essays");
    history.undo();
    history.undo();
    expect(history.state.piles).toEqual({});
  });

  it("take Items by hand, with a Card or without; no Pile named means My pile", () => {
    const { add, articles, list, pileOf, history } = setup();
    expect(pileOf(add("a", articles))).toBe(articles);
    expect(pileOf(add("b", articles, list))).toBe(articles);
    expect(history.state.lists[list]!.cardIds).toHaveLength(1);
    expect(pileOf(add("c"))).toBe(MY_PILE_ID);
  });

  it("pass Items to each other, which keep their Cards, also on a locked Board", () => {
    const { add, articles, list, board, pileOf, history, step } = setup();
    const a = add("a", undefined, list);
    const b = add("b");
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    const before = history.state;
    step({ kind: "moveItemsToPile", itemIds: [a, b], pileId: articles });
    expect([pileOf(a), pileOf(b)]).toEqual([articles, articles]);
    expect(history.state.cards).toBe(before.cards);
    expect(history.state.lists).toBe(before.lists);
    step({ kind: "moveItemsToPile", itemIds: [a], pileId: MY_PILE_ID });
    expect(pileOf(a)).toBe(MY_PILE_ID);
    history.undo();
    history.undo();
    expect(history.state).toEqual(before);
    // Where it is already: nothing to undo.
    step({ kind: "moveItemsToPile", itemIds: [a], pileId: MY_PILE_ID });
    expect(history.canRedo).toBe(true);
  });

  it("take no Item that only a Source delivers, and no Source's Pile takes one", () => {
    const { add, articles, source, pileOf, step } = setup();
    const [wishlist, x] = source("x") as [Id, Id];
    const a = add("a");
    const move = (itemIds: Id[], pileId: Id) => () =>
      step({ kind: "moveItemsToPile", itemIds, pileId });
    expect(move([a, x], articles)).toThrow(OperationError);
    expect(pileOf(a)).toBe(MY_PILE_ID);
    expect(move([a], wishlist)).toThrow(OperationError);
    expect(move([a], "gone")).toThrow(OperationError);
    expect(move(["gone"], articles)).toThrow(OperationError);
  });

  it("refuse a long name, an unknown Pile, a Source's Pile, and My pile's renaming or deletion", () => {
    const { step, source, add } = setup();
    const [wishlist] = source("x") as [Id];
    const name = "n".repeat(201);
    const refused = (op: Operation) =>
      expect(() => step(op)).toThrow(OperationError);
    refused({ kind: "createPile", name });
    for (const pileId of ["gone", wishlist, MY_PILE_ID]) {
      refused({ kind: "renamePile", pileId, name: "x" });
      refused({ kind: "deletePile", pileId, keepItems: true });
    }
    expect(() => add("a", wishlist)).toThrow(OperationError);
    expect(() => add("a", "gone")).toThrow(OperationError);
  });

  it("come after My pile and before the Sources, oldest first, until moved", () => {
    const { history, step, source, articles } = setup();
    const [wishlist] = source("x") as [Id];
    const [essays] = step({ kind: "createPile", name: "Essays" }) as [Id];
    expect(pileIdsInOrder(history.state)).toEqual([
      MY_PILE_ID,
      articles,
      essays,
      wishlist,
    ]);
    step({ kind: "reorderPiles", pileId: essays, toIndex: 0 });
    expect(pileIdsInOrder(history.state)).toEqual([
      essays,
      MY_PILE_ID,
      articles,
      wishlist,
    ]);
  });
});

describe("deletePile (§4.9)", () => {
  it("moves the Items to My pile with their Cards, and undo brings everything back", () => {
    const { history, step, add, board, list, articles } = setup();
    const item = add("a", articles, list);
    step({ kind: "setPileColor", pileId: articles, color: "#ff0000" });
    step({ kind: "reorderPiles", pileId: articles, toIndex: 0 });
    step({ kind: "setBoardHiddenPiles", boardId: board, pileIds: [articles] });
    // The sort and the filter aren't operations, so the State takes them as the app stores them.
    const before: State = {
      ...history.state,
      settings: {
        ...history.state.settings,
        pileSorts: { [articles]: { field: "title", direction: "asc" } },
        pileFilters: { [articles]: { onSale: "include" } },
      },
    };
    const next = new History(before, {
      newId: sequentialIds("next"),
      now: () => 100,
    });
    next.do({ kind: "deletePile", pileId: articles, keepItems: true });
    const { state } = next;
    expect(state.items[item]!.ownPileId).toBe(MY_PILE_ID);
    expect(state.lists).toEqual(before.lists);
    expect(state.piles).toEqual({});
    expect(state.settings).toMatchObject({
      pileColors: {},
      pileSorts: {},
      pileFilters: {},
    });
    expect(state.settings.pilesPanelOrder).toEqual([MY_PILE_ID]);
    expect(state.boards[board]).not.toHaveProperty("hiddenPileIds");
    next.undo();
    expect(next.state).toEqual(before);
  });

  it("deletes the Items and their Cards otherwise, but not one a Source delivers", () => {
    const { history, add, source, list, articles } = setup();
    const mine = add("a", articles, list);
    const [wishlist, shared] = source("b") as [Id, Id];
    const other = new History(moved(history.state, shared, articles), {
      newId: sequentialIds("other"),
      now: () => 100,
    });
    other.do({ kind: "deletePile", pileId: articles, keepItems: false });
    expect(other.state.items).not.toHaveProperty(mine);
    expect(other.state.lists[list]!.cardIds).toEqual([]);
    expect(other.state.items[shared]).not.toHaveProperty("ownPileId");
    expect(other.state.sources[wishlist]!.itemIds).toEqual([shared]);
  });

  it("is refused when it would delete a Card on a locked Board, and works with keepItems", () => {
    const { step, add, board, list, articles, pileOf } = setup();
    const item = add("a", articles, list);
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    const remove = (keepItems: boolean) =>
      step({ kind: "deletePile", pileId: articles, keepItems });
    expect(() => remove(false)).toThrow(OperationError);
    remove(true);
    expect(pileOf(item)).toBe(MY_PILE_ID);
  });
});

describe("Orphans and Own piles (§4.3)", () => {
  /** An Orphan of a Source, and a way to have the Source deliver it again, with the Orphan in `pileId`. */
  function redeliver(pileId: Id) {
    const { history, step, source, list } = setup();
    const [wishlist, item] = source("x") as [Id, Id];
    step({ kind: "placeItem", itemId: item, listId: list, index: 0 });
    step({ kind: "refreshSource", sourceId: wishlist, rows: [] });
    expect(history.state.items[item]!.ownPileId).toBe(MY_PILE_ID);
    const own =
      pileId === "articles" ? Object.keys(history.state.piles)[0]! : pileId;
    const next = new History(moved(history.state, item, own), {
      newId: sequentialIds("next"),
      now: () => 100,
    });
    next.do({
      kind: "refreshSource",
      sourceId: wishlist,
      rows: [{ text: "x" }],
    });
    const { state } = next;
    return { item, own, state, held: state.sources[wishlist]!.itemIds };
  }

  it("re-adopts one from My pile", () => {
    const { item, state, held } = redeliver(MY_PILE_ID);
    expect(held).toEqual([item]);
    expect(state.items[item]).not.toHaveProperty("ownPileId");
  });

  it("leaves one in another Own pile, and gives the Source an Item of its own", () => {
    const { item, own, state, held } = redeliver("articles");
    expect(held).toHaveLength(1);
    expect(held).not.toContain(item);
    expect(state.items[item]!.ownPileId).toBe(own);
  });
});

describe("a page that an Own pile already has (§18.6)", () => {
  it("is updated there, and no Item is added", () => {
    const { history, step, add, articles, pileOf } = setup();
    const item = add("https://example.com/a", articles);
    step({
      kind: "addPage",
      id: "page",
      targetUrl: "https://example.com/a",
      userTags: ["later"],
    });
    expect(Object.keys(history.state.items)).toEqual([item]);
    expect(history.state.items[item]!.userTags).toEqual(["later"]);
    expect(pileOf(item)).toBe(articles);
  });
});

describe("the Pile of a saved page (§18.3)", () => {
  /** A page's Pile, with "Games" the main default and "Articles" that of the Board, whose List is "l". */
  function pages() {
    const { step, board, articles, pileOf } = setup();
    const [games] = step({ kind: "createPile", name: "Games" }) as [Id];
    const [listId] = step({
      kind: "addList",
      boardId: board,
      title: "To buy",
    }) as [Id];
    step({ kind: "setDefaultPile", pileId: games });
    step({ kind: "setBoardDefaultPile", boardId: board, pileId: articles });
    let next = 0;
    const pileOfPage = (fields: Partial<AddPageOperation>) => {
      const id = `page-${++next}`;
      const targetUrl = `https://example.com/${id}`;
      step({ kind: "addPage", id, targetUrl, ...fields });
      return pileOf(id);
    };
    return { step, board, listId, articles, games, pileOfPage };
  }

  it("is the default of its Board, or the main one without a Board", () => {
    const { board, listId, articles, games, pileOfPage } = pages();
    expect(pileOfPage({ destination: { listId } })).toBe(articles);
    const destination = { boardId: board, newListTitle: "New" };
    expect(pileOfPage({ destination })).toBe(articles);
    expect(pileOfPage({})).toBe(games);
    expect(pileOfPage({ destination: { listId: "gone" } })).toBe(games);
  });

  it("is the one it names, and the default for an id that names no Own pile", () => {
    const { step, listId, articles, games, pileOfPage } = pages();
    const destination = { listId };
    expect(pileOfPage({ destination, pileId: games })).toBe(games);
    expect(pileOfPage({ destination, pileId: MY_PILE_ID })).toBe(MY_PILE_ID);
    expect(pileOfPage({ destination, pileId: DEFAULT_PILE_ID })).toBe(articles);
    step({ kind: "deletePile", pileId: games, keepItems: true });
    expect(pileOfPage({ destination, pileId: games })).toBe(articles);
    expect(pileOfPage({ pileId: games })).toBe(MY_PILE_ID);
  });

  it("is the Board's also when that is locked, which gives no Card", () => {
    const { step, board, listId, articles, pileOfPage } = pages();
    step({ kind: "setBoardLocked", boardId: board, locked: true });
    expect(pileOfPage({ destination: { listId } })).toBe(articles);
  });
});

describe("the options of an Own pile (§5.5.3)", () => {
  const STEAM = "https://store.steampowered.com/app/620/";
  const FILM = "https://letterboxd.com/film/heat-1995/";
  const SHOP = "https://shop.example/lamp";

  /** The setup, with the Own pile "Games" of the Type Game, on shared metadata. */
  function setupGames() {
    const base = setup();
    const { step, history } = base;
    const [games] = step({
      kind: "createPile",
      name: "Games",
      options: { type: "game", useSharedMetadata: true },
    }) as [Id];
    const optionsOf = (item: Id) => {
      const { type, metadataMode } = history.state.items[item]!;
      return [type, metadataMode];
    };
    return { ...base, games, optionsOf };
  }

  it("are left out at their defaults", () => {
    const { history, step, articles } = setup();
    const plain = history.state.piles[articles]!;
    const options = { type: "book", useSharedMetadata: true } as const;
    step({ kind: "setPileOptions", pileId: articles, options });
    expect(history.state.piles[articles]).toMatchObject(options);
    step({
      kind: "setPileOptions",
      pileId: articles,
      options: { useSharedMetadata: false },
    });
    expect(history.state.piles[articles]!.type).toBe("book");
    step({
      kind: "setPileOptions",
      pileId: articles,
      options: { type: "mixed" },
    });
    expect({ ...history.state.piles[articles], updatedAt: 0 }).toEqual({
      ...plain,
      updatedAt: 0,
    });
  });

  it("are for what is added by hand, where its link implies no Type", () => {
    const { add, games, articles, optionsOf } = setupGames();
    expect(optionsOf(add("Hades", games))).toEqual(["game", "target"]);
    expect(optionsOf(add(SHOP, games))).toEqual(["game", "catalog"]);
    expect(optionsOf(add(FILM, games))).toEqual(["film", "catalog"]);
    expect(optionsOf(add(STEAM, games))).toEqual(["game", "catalog"]);
    expect(optionsOf(add("Hades", articles))).toEqual([undefined, "target"]);
    expect(optionsOf(add(STEAM))).toEqual(["game", "target"]);
  });

  it("hold for a List's box too, when the Pile is its Board's default", () => {
    const { add, step, games, board, list, optionsOf } = setupGames();
    step({ kind: "setBoardDefaultPile", boardId: board, pileId: games });
    expect(optionsOf(add(SHOP, undefined, list))).toEqual(["game", "catalog"]);
  });

  it("give a saved page its Type only when neither the user, its link nor the page does", () => {
    const { step, games, optionsOf, history } = setupGames();
    let count = 0;
    const save = (fields: Partial<AddPageOperation>) => {
      const id = `page-${count++}`;
      step({
        kind: "addPage",
        id,
        targetUrl: `${SHOP}/${id}`,
        pileId: games,
        ...fields,
      });
      return id;
    };
    expect(optionsOf(save({}))).toEqual(["game", "catalog"]);
    expect(optionsOf(save({ pageType: "Product" }))[0]).toBe("product");
    expect(optionsOf(save({ type: "other" }))[0]).toBe("other");
    expect(optionsOf(save({ targetUrl: FILM }))[0]).toBe("film");
    // A page type sortpile doesn't know brings none, and the chip has nothing left to ask.
    const unknown = save({ pageType: "Thing" });
    expect(optionsOf(unknown)[0]).toBe("game");
    expect(history.state.items[unknown]).not.toHaveProperty("pageType");
  });

  it("change nothing on an Item that moves there, or that a saved page finds there", () => {
    const { add, step, games, articles, history } = setupGames();
    const item = add(SHOP, articles);
    step({ kind: "moveItemsToPile", itemIds: [item], pileId: games });
    step({ kind: "addPage", id: "page", targetUrl: SHOP, pileId: games });
    expect(history.state.items).not.toHaveProperty("page");
    expect(history.state.items[item]).not.toHaveProperty("type");
    expect(history.state.items[item]!.metadataMode).toBe("target");
  });

  it("hold for the first link of a text there, whose own Type stays", () => {
    const { add, step, games, optionsOf } = setupGames();
    const linked = (type?: "other") => {
      const itemId = add("Heat", games);
      if (type !== undefined) step({ kind: "editItem", itemId, type });
      return (targetUrl: string) => {
        step({ kind: "editItem", itemId, targetUrl });
        return optionsOf(itemId);
      };
    };
    expect(linked()(FILM)).toEqual(["film", "catalog"]);
    expect(linked()(SHOP)).toEqual(["game", "catalog"]);
    expect(linked("other")(STEAM)).toEqual(["other", "catalog"]);
  });

  it("are given to all its Items at once, undone in one step, and to no others", () => {
    const { add, step, articles, history, optionsOf } = setupGames();
    const [text, shop, film] = ["Heat", SHOP, FILM].map((line) =>
      add(line, articles),
    ) as [Id, Id, Id];
    step({ kind: "editItem", itemId: film, type: "other" });
    const elsewhere = add(SHOP);
    const before = history.state;
    step({
      kind: "setPileOptions",
      pileId: articles,
      options: { type: "book", useSharedMetadata: true },
    });
    expect(history.state.items).toBe(before.items);
    history.undo();
    step({
      kind: "batch",
      operations: [
        {
          kind: "setPileOptions",
          pileId: articles,
          options: { type: "game", useSharedMetadata: true },
        },
        { kind: "applyPileOptions", pileId: articles },
      ],
    });
    expect(optionsOf(text)).toEqual(["game", "target"]);
    expect(optionsOf(shop)).toEqual(["game", "catalog"]);
    expect(optionsOf(film)).toEqual(["film", "catalog"]);
    expect(history.state.items[elsewhere]).toBe(before.items[elsewhere]);
    history.undo();
    expect(history.state).toEqual(before);
  });

  it("count the Items a Source delivers too, which change there as well", () => {
    const { source, add, articles, history } = setup();
    const [wishlist, x] = source("x", "y") as [Id, Id];
    add("a", articles);
    const shared = moved(history.state, x, articles);
    expect(itemsInOtherPiles(shared, articles)).toBe(1);
    expect(itemsInOtherPiles(shared, wishlist)).toBe(1);
  });

  it("are refused for My pile and a Source's", () => {
    const { step, source } = setup();
    const [wishlist] = source("x") as [Id];
    for (const pileId of [MY_PILE_ID, wishlist, "gone"]) {
      const options = { type: "game" } as const;
      expect(() => step({ kind: "setPileOptions", pileId, options })).toThrow(
        OperationError,
      );
      expect(() => step({ kind: "applyPileOptions", pileId })).toThrow(
        OperationError,
      );
    }
  });
});

describe("a Backup with Own piles (§11.4)", () => {
  const read = (state: State) => fromBackup(toBackup(state));

  it("keeps their options, and refuses damaged ones", () => {
    const { history, step, articles } = setup();
    const withOptions = (options: object): State => ({
      ...history.state,
      piles: {
        [articles]: { ...history.state.piles[articles]!, ...options },
      },
    });
    step({
      kind: "setPileOptions",
      pileId: articles,
      options: { type: "game", useSharedMetadata: true },
    });
    expect(read(history.state)).toEqual(history.state);
    expect(() => read(withOptions({ type: "mixed" }))).toThrow();
    expect(() => read(withOptions({ useSharedMetadata: 1 }))).toThrow();
  });

  it("keeps them", () => {
    const { history, add, articles } = setup();
    add("a", articles);
    expect(read(history.state)).toEqual(history.state);
  });

  it("puts the Items of a Pile that doesn't exist in My pile, and drops its id from what shows", () => {
    const { history, step, add, board, articles } = setup();
    const item = add("a", articles);
    step({ kind: "setBoardHiddenPiles", boardId: board, pileIds: [articles] });
    const state = read({ ...history.state, piles: {} });
    expect(state.items[item]!.ownPileId).toBe(MY_PILE_ID);
    expect(state.boards[board]).not.toHaveProperty("hiddenPileIds");
  });
});
