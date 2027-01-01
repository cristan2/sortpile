import {
  apply,
  emptyState,
  filterMatcher,
  MY_PILE_ID,
  placedItemIds,
  sequentialIds,
  type Board,
  type Context,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  cardCount,
  defaultRole,
  pileDeletion,
  pileIdsOf,
  pileName,
  piles,
  PILES_SEARCH_FIRST_ROWS,
  PILES_SEARCH_SHOW_ALL_MAX,
  searchPiles,
  searchRowLimit,
  shownPiles,
  type Pile,
} from "./piles.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

/** Applies an operation and returns the new State with the ids it created. */
function run(state: State, op: Operation) {
  const { state: next, createdIds } = apply(state, op, ctx);
  return { state: next, ids: createdIds };
}

function twoBoards() {
  let { state, ids } = run(emptyState(), { kind: "createBoard", name: "A" });
  const a = ids[0]!;
  ({ state, ids } = run(state, { kind: "createBoard", name: "B" }));
  const b = ids[0]!;
  ({ state, ids } = run(state, { kind: "addList", boardId: a, title: "a" }));
  const listA = ids[0]!;
  ({ state, ids } = run(state, { kind: "addList", boardId: b, title: "b" }));
  const listB = ids[0]!;
  return { state, a, b, listA, listB };
}

describe("shownPiles", () => {
  it("leaves out the Board's hidden Piles, and none without a Board or a choice", () => {
    const all = piles(emptyState());
    const board = { hiddenPileIds: [MY_PILE_ID] } as unknown as Board;
    expect(shownPiles(all, undefined)).toEqual(all);
    expect(shownPiles(all, {} as Board)).toEqual(all);
    expect(shownPiles(all, board)).toEqual([]);
  });
});

describe("piles", () => {
  it("shows My pile even when it is empty", () => {
    expect(piles(emptyState())).toEqual([
      { id: MY_PILE_ID, name: "My pile", items: [] },
    ]);
  });

  it("keeps My pile in the order the Items were added, however they are keyed", () => {
    const { state } = run(emptyState(), {
      kind: "addItemsFromLines",
      text: "one\ntwo\nthree",
    });
    // As a reload may hand them back.
    const items = Object.fromEntries(Object.entries(state.items).reverse());
    const [mine] = piles({ ...state, items });
    expect(mine!.items.map((item) => item.text)).toEqual([
      "one",
      "two",
      "three",
    ]);
  });

  it("lists one Pile per Source after My pile, oldest Source first, its Items in Pile order", () => {
    let clock = 0;
    const timed: Context = { newId: sequentialIds("s"), now: () => ++clock };
    let state = emptyState();
    for (const name of ["First", "Second"]) {
      state = apply(
        state,
        {
          kind: "addSource",
          source: { kind: "fake", name, config: {} },
          rows: [
            { text: `${name} b`, rank: 2 },
            { text: `${name} a`, rank: 1 },
          ],
        },
        timed,
      ).state;
    }
    const [, first, second] = piles(state);
    expect([first?.name, second?.name]).toEqual(["First", "Second"]);
    expect(first?.source?.name).toBe("First");
    expect(second?.items.map((item) => item.text)).toEqual([
      "Second a",
      "Second b",
    ]);
  });
});

describe("Own piles (§4.9)", () => {
  /** "Articles", holding a and b, with b also delivered by a Source, and a Card for each on two Boards. */
  function articles() {
    const { state: boards, listA, listB } = twoBoards();
    let { state, ids } = run(boards, { kind: "createPile", name: "Articles" });
    const pileId = ids[0]!;
    ({ state, ids } = run(state, {
      kind: "addItemsFromLines",
      text: "a\nb",
      pileId,
      listId: listA,
    }));
    const [a, b] = ids as [string, string];
    ({ state } = run(state, {
      kind: "placeItem",
      itemId: a,
      listId: listB,
      index: 0,
    }));
    const shared: State = {
      ...state,
      items: {
        ...state.items,
        [b]: {
          ...state.items[b]!,
          origins: [{ sourceId: "s", receivedIndex: 0 }],
        },
      },
    };
    return { state, shared, pileId };
  }

  it("stand after My pile with their name and Items, and no Source", () => {
    const { state, pileId } = articles();
    const [mine, own] = piles(state);
    expect(mine).toMatchObject({ id: MY_PILE_ID, name: "My pile", items: [] });
    expect(own).toMatchObject({ id: pileId, name: "Articles" });
    expect(own!.items.map((item) => item.text)).toEqual(["a", "b"]);
    expect(own).not.toHaveProperty("source");
    expect(pileIdsOf(own!.items[0]!)).toEqual([pileId]);
    expect(pileName(state, pileId)).toBe("Articles");
  });

  it("say which one takes what is added on the open Board, and what can be chosen", () => {
    const { state, pileId } = articles();
    const [a, b] = state.settings.boardOrder as [string, string];
    const role = (of: State, board: string | undefined, id: string) =>
      defaultRole(of, board === undefined ? undefined : of.boards[board], id);
    expect(role(twoBoards().state, undefined, MY_PILE_ID)).toEqual({
      canBeMain: false,
      canBeBoards: false,
      isBoards: false,
    });
    expect(role(state, a, MY_PILE_ID)).toEqual({
      mark: "default",
      canBeMain: false,
      canBeBoards: true,
      isBoards: false,
    });
    expect(role(state, undefined, pileId)).toEqual({
      canBeMain: true,
      canBeBoards: false,
      isBoards: false,
    });
    const own = run(state, {
      kind: "setBoardDefaultPile",
      boardId: a,
      pileId,
    }).state;
    expect(role(own, a, pileId)).toEqual({
      mark: "default here",
      canBeMain: true,
      canBeBoards: false,
      isBoards: true,
    });
    expect(role(own, a, MY_PILE_ID)).not.toHaveProperty("mark");
    expect(role(own, b, MY_PILE_ID).mark).toBe("default");
    expect(pileDeletion(own, pileId).defaults).toEqual({
      main: false,
      boards: 1,
      successor: "My pile",
    });
    // My pile pinned on a Board, and then left alone: nothing to say or to choose.
    const pinned = run(state, {
      kind: "setBoardDefaultPile",
      boardId: a,
      pileId: MY_PILE_ID,
    }).state;
    expect(role(pinned, a, MY_PILE_ID).isBoards).toBe(true);
    const alone = run(pinned, { kind: "deletePile", pileId, keepItems: true });
    expect(role(alone.state, a, MY_PILE_ID)).toEqual({
      canBeMain: false,
      canBeBoards: false,
      isBoards: false,
    });
    const both = run(own, { kind: "setDefaultPile", pileId }).state;
    expect(pileDeletion(both, pileId).defaults).toEqual({
      main: true,
      boards: 1,
      successor: "My pile",
    });
  });

  it("say what deleting them reaches, without what a Source delivers too", () => {
    const { state, shared, pileId } = articles();
    expect(pileDeletion(state, pileId)).toEqual({
      items: 2,
      deleted: 2,
      cards: 3,
    });
    expect(pileDeletion(shared, pileId)).toEqual({
      items: 2,
      deleted: 1,
      cards: 2,
    });
  });
});

describe("placedItemIds and cardCount", () => {
  it("counts an Item as placed on the current Board only, and its Cards on all", () => {
    const setup = twoBoards();
    let { state } = setup;
    const added = run(state, { kind: "addItemsFromLines", text: "one" });
    state = added.state;
    const itemId = added.ids[0]!;
    state = run(state, {
      kind: "placeItem",
      itemId,
      listId: setup.listB,
      index: 0,
    }).state;
    expect(placedItemIds(state, state.boards[setup.a]).has(itemId)).toBe(false);
    expect(placedItemIds(state, state.boards[setup.b]).has(itemId)).toBe(true);
    expect(placedItemIds(state, undefined).size).toBe(0);
    expect(cardCount(state, itemId)).toBe(1);
    state = run(state, {
      kind: "placeItem",
      itemId,
      listId: setup.listA,
      index: 0,
    }).state;
    expect(cardCount(state, itemId)).toBe(2);
  });
});

describe("searchPiles", () => {
  /** Two Piles: Doom 10, Doom 2 and Chess in My pile, Doom 3 and Go in Wishlist. */
  function twoPiles(): { all: Pile[]; id: (title: string) => string } {
    const { state } = run(emptyState(), {
      kind: "addItemsFromLines",
      text: "Doom 10\nDoom 2\nChess\nDoom 3\nGo",
    });
    const items = Object.values(state.items);
    const id = (title: string) => items.find((i) => i.text === title)!.id;
    const pick = (...titles: string[]) =>
      titles.map((title) => state.items[id(title)]!);
    return {
      all: [
        {
          id: MY_PILE_ID,
          name: "My pile",
          items: pick("Doom 10", "Doom 2", "Chess"),
        },
        { id: "wishlist", name: "Wishlist", items: pick("Doom 3", "Go") },
      ],
      id,
    };
  }
  const view = (result: ReturnType<typeof searchPiles>) =>
    result.groups.map((g) => [g.pile.name, g.found, g.rows.map((i) => i.text)]);

  it("groups the matches by Pile, leaving out the Piles without one", () => {
    const { all } = twoPiles();
    const doom = searchPiles(all, " doom ", new Set(), {});
    expect(view(doom)).toEqual([
      ["My pile", 2, ["Doom 10", "Doom 2"]],
      ["Wishlist", 1, ["Doom 3"]],
    ]);
    expect(doom.found).toBe(3);
    expect(view(searchPiles(all, "go", new Set(), {}))).toEqual([
      ["Wishlist", 1, ["Go"]],
    ]);
  });

  it("keeps each Pile's own sort", () => {
    const { all } = twoPiles();
    const sorts = {
      [MY_PILE_ID]: { field: "title", direction: "asc" },
    } as const;
    expect(view(searchPiles(all, "doom", new Set(), sorts))[0]).toEqual([
      "My pile",
      2,
      ["Doom 2", "Doom 10"],
    ]);
  });

  it("counts the hidden matches apart", () => {
    const { all, id } = twoPiles();
    const hidden = new Set([id("Doom 3"), id("Go")]);
    const result = searchPiles(all, "doom", hidden, {});
    expect(result).toMatchObject({ found: 2, hiddenPlaced: 1 });
    expect(result.groups).toHaveLength(1);
  });

  it("caps the rows over all the Piles, but not the counts", () => {
    const { all } = twoPiles();
    const result = searchPiles(all, "doom", new Set(), {}, 1);
    expect(view(result)).toEqual([
      ["My pile", 2, ["Doom 10"]],
      ["Wishlist", 1, []],
    ]);
    expect(result.found).toBe(3);
  });

  it("finds what passes the filter, with and without a text", () => {
    const { all: plain, id } = twoPiles();
    const withDemo = new Set(["Doom 10", "Chess", "Doom 3"].map(id));
    const all: Pile[] = plain.map((pile) => ({
      ...pile,
      items: pile.items.map((item) => ({
        ...item,
        preview: {
          title: item.text!,
          site: "",
          fetchedAt: 1,
          storeFacts: { hasDemo: withDemo.has(item.id) },
        },
      })),
    }));
    const demos = filterMatcher({ hasDemo: "include" }, {});
    const search = (query: string, hidden: string[] = []) =>
      searchPiles(all, query, new Set(hidden), {}, undefined, demos);

    expect(view(search(""))).toEqual([
      ["My pile", 2, ["Doom 10", "Chess"]],
      ["Wishlist", 1, ["Doom 3"]],
    ]);
    expect(view(search("doom"))).toEqual([
      ["My pile", 1, ["Doom 10"]],
      ["Wishlist", 1, ["Doom 3"]],
    ]);
    // Go is Placed too, but the filter leaves it out first.
    expect(search("", [id("Doom 3"), id("Go")])).toMatchObject({
      found: 2,
      hiddenPlaced: 1,
    });
  });
});

describe("searchRowLimit", () => {
  it("shows every match up to the maximum, and each Pile's first rows above it", () => {
    expect(searchRowLimit(PILES_SEARCH_SHOW_ALL_MAX, false)).toBe(Infinity);
    expect(searchRowLimit(PILES_SEARCH_SHOW_ALL_MAX + 1, false)).toBe(
      PILES_SEARCH_FIRST_ROWS,
    );
  });

  it("shows every match of a Pile shown in full", () => {
    expect(searchRowLimit(PILES_SEARCH_SHOW_ALL_MAX + 1, true)).toBe(Infinity);
  });
});
