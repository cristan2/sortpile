import {
  apply,
  emptyState,
  MY_PILE_ID,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import type { Drop } from "../drag/types.ts";
import { dropOperation, gapToIndex, movePileTo } from "./drops.ts";

describe("gapToIndex", () => {
  const order = ["a", "b", "c"];

  it("gives the position in the resulting order for a move within the order", () => {
    expect(gapToIndex(order, order, 0, "b")).toBe(0);
    expect(gapToIndex(order, order, 3, "b")).toBe(2);
    expect(gapToIndex(order, order, 3, "a")).toBe(2);
    expect(gapToIndex(order, order, 0, "c")).toBe(0);
  });

  it("is null on either side of where the moved id already is", () => {
    expect(gapToIndex(order, order, 1, "b")).toBeNull();
    expect(gapToIndex(order, order, 2, "b")).toBeNull();
    expect(gapToIndex(order, order, 0, "a")).toBeNull();
  });

  it("inserts a new id at the gap", () => {
    expect(gapToIndex(order, order, 0, undefined)).toBe(0);
    expect(gapToIndex(order, order, 3, undefined)).toBe(3);
    expect(gapToIndex([], [], 0, undefined)).toBe(0);
  });

  it("lands next to the shown ids when some are hidden", () => {
    const all = ["a", "h1", "b", "h2"];
    const shown = ["a", "b"];
    // Before b: right before it, after the hidden h1.
    expect(gapToIndex(all, shown, 1, undefined)).toBe(2);
    // After the last shown: right after b, before the hidden h2.
    expect(gapToIndex(all, shown, 2, undefined)).toBe(3);
    expect(gapToIndex(all, shown, 2, "a")).toBe(2);
  });

  it("goes to the end when nothing is shown, and changes nothing when only the moved id is", () => {
    expect(gapToIndex(["h1", "h2"], [], 0, undefined)).toBe(2);
    expect(gapToIndex(["h1", "a", "h2"], ["a"], 0, "a")).toBeNull();
    expect(gapToIndex(["h1", "a", "h2"], ["a"], 1, "a")).toBeNull();
  });
});

/** A Board with Lists "one" (Cards a, b, c) and "two" (Card d), and a second Board. */
function setup() {
  const ctx: Context = { newId: sequentialIds(), now: () => 1 };
  let state: State = emptyState();
  const run = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const [board] = run({ kind: "createBoard", name: "Games" }) as [Id];
  const [one] = run({ kind: "addList", boardId: board, title: "One" }) as [Id];
  const [two] = run({ kind: "addList", boardId: board, title: "Two" }) as [Id];
  run({ kind: "addItemsFromLines", text: "a\nb\nc", listId: one });
  run({ kind: "addItemsFromLines", text: "d", listId: two });
  const [other] = run({ kind: "createBoard", name: "Films" }) as [Id];
  const [far] = run({ kind: "addList", boardId: other, title: "Far" }) as [Id];
  const cardIds = (listId: Id) => state.lists[listId]!.cardIds;
  const [a, b, c] = cardIds(one) as [Id, Id, Id];
  const [d] = cardIds(two) as [Id];
  return { state, board, other, one, two, far, a, b, c, d, cardIds };
}

describe("movePileTo", () => {
  /** My pile and the Piles a, b, c and d, in that order. */
  const state = ["a", "b", "c", "d"].reduce(
    (state, id, index) =>
      apply(
        state,
        {
          kind: "addSource",
          source: { kind: "fake", name: id, config: {} },
          rows: [],
        },
        { newId: () => id, now: () => index + 1 },
      ).state,
    emptyState(),
  );
  /** The full order after moving a Pile to a place among the shown ones, or null for no move. */
  const moved = (shown: Id[], pileId: Id, to: number) => {
    const operation = movePileTo(state, shown, pileId, to);
    return operation === null
      ? null
      : apply(state, operation, { newId: () => "", now: () => 9 }).state
          .settings.pilesPanelOrder;
  };

  it("moves a Pile past hidden ones, and past none that it needn't", () => {
    // b is hidden, then c is.
    expect(moved([MY_PILE_ID, "a", "c", "d"], "a", 2)).toEqual([
      MY_PILE_ID,
      "b",
      "c",
      "a",
      "d",
    ]);
    expect(moved([MY_PILE_ID, "a", "b", "d"], "a", 2)).toEqual([
      MY_PILE_ID,
      "b",
      "a",
      "c",
      "d",
    ]);
    expect(moved(["a", "c", "d"], "c", 0)).toEqual([
      MY_PILE_ID,
      "c",
      "a",
      "b",
      "d",
    ]);
  });

  it("moves nothing to where it is, past an end, or for a Pile that is hidden or gone", () => {
    const shown = ["a", "c"];
    expect(moved(shown, "a", 0)).toBeNull();
    expect(moved(shown, "a", -1)).toBeNull();
    expect(moved(shown, "c", 2)).toBeNull();
    expect(moved(shown, "b", 0)).toBeNull();
    expect(moved(["gone", "a"], "gone", 1)).toBeNull();
    expect(moved(["gone", "a"], "a", 0)).toBeNull();
  });
});

describe("dropOperation", () => {
  it("moves a Card within its List, and makes nothing for a drop where it was", () => {
    const { state, one, a, b, c } = setup();
    const drop = (gap: number): Drop => ({
      source: { kind: "card", cardId: a },
      target: { kind: "list", listId: one },
      gap,
      shownIds: [a, b, c],
    });
    expect(dropOperation(state, drop(3))).toEqual({
      kind: "moveCard",
      cardId: a,
      toListId: one,
      toIndex: 2,
    });
    expect(dropOperation(state, drop(0))).toBeNull();
    expect(dropOperation(state, drop(1))).toBeNull();
  });

  it("moves a Card to another List of its Board, but not to another Board's", () => {
    const { state, two, far, b, d } = setup();
    const source = { kind: "card", cardId: b } as const;
    expect(
      dropOperation(state, {
        source,
        target: { kind: "list", listId: two },
        gap: 0,
        shownIds: [d],
      }),
    ).toEqual({ kind: "moveCard", cardId: b, toListId: two, toIndex: 0 });
    expect(
      dropOperation(state, {
        source,
        target: { kind: "list", listId: far },
        gap: 0,
        shownIds: [],
      }),
    ).toBeNull();
  });

  it("places an Item, counting its Card on the Board as the one that moves", () => {
    const { state, one, two, a, b, c, d } = setup();
    const itemOf = (cardId: Id) => state.cards[cardId]!.itemId;
    // The Item of d already has a Card in "two": dropping it right after d changes nothing.
    expect(
      dropOperation(state, {
        source: { kind: "item", itemId: itemOf(d), pileId: MY_PILE_ID },
        target: { kind: "list", listId: two },
        gap: 1,
        shownIds: [d],
      }),
    ).toBeNull();
    expect(
      dropOperation(state, {
        source: { kind: "item", itemId: itemOf(d), pileId: MY_PILE_ID },
        target: { kind: "list", listId: one },
        gap: 1,
        shownIds: [a, b, c],
      }),
    ).toEqual({ kind: "placeItem", itemId: itemOf(d), listId: one, index: 1 });
  });

  it("makes nothing for an Item Placed through a Duplicate's Card (§3.4)", () => {
    const ctx: Context = { newId: sequentialIds("dup"), now: () => 2 };
    const url = "https://store.steampowered.com/app/10/";
    const { state: base, board, one } = setup();
    let state = apply(
      base,
      { kind: "addItemsFromLines", text: url, listId: one },
      ctx,
    ).state;
    const added = apply(state, { kind: "addItemsFromLines", text: url }, ctx);
    state = added.state;
    const duplicate = added.createdIds[0]!;
    expect(state.boards[board]).toBeDefined();
    expect(
      dropOperation(state, {
        source: { kind: "item", itemId: duplicate, pileId: MY_PILE_ID },
        target: { kind: "list", listId: one },
        gap: 0,
        shownIds: state.lists[one]!.cardIds,
      }),
    ).toBeNull();
  });

  it("reorders Lists and Boards", () => {
    const { state, board, other, one } = setup();
    const [c1, c2] = state.boards[board]!.columns.map(({ id }) => id) as [
      Id,
      Id,
    ];
    expect(
      dropOperation(state, {
        source: { kind: "list", listId: one },
        target: { kind: "board", boardId: board },
        gap: 2,
        shownIds: [c1, c2],
      }),
    ).toEqual({ kind: "moveColumn", columnId: c1, toIndex: 1 });
    expect(
      dropOperation(state, {
        source: { kind: "list", listId: one },
        target: { kind: "board", boardId: board },
        gap: 1,
        shownIds: [c1, c2],
      }),
    ).toBeNull();
    expect(
      dropOperation(state, {
        source: { kind: "board", boardId: other },
        target: { kind: "boards" },
        gap: 0,
        shownIds: [board, other],
      }),
    ).toEqual({ kind: "reorderBoards", boardId: other, toIndex: 0 });
  });

  it("takes a stacked List out of its Column into a new one at the gap", () => {
    const { state: start, board, one, two } = setup();
    const [c1] = start.boards[board]!.columns.map(({ id }) => id) as [Id];
    const state = apply(
      start,
      { kind: "moveList", listId: two, toColumnId: c1, toIndex: 1 },
      { newId: sequentialIds("x"), now: () => 1 },
    ).state;
    expect(
      dropOperation(state, {
        source: { kind: "list", listId: one },
        target: { kind: "board", boardId: board },
        gap: 1,
        shownIds: [c1],
      }),
    ).toEqual({ kind: "moveList", listId: one, newColumnAt: 1 });
  });

  it("drops a List above or below the Lists of a Column, and a drop where it was makes nothing", () => {
    const { state, board, one, two } = setup();
    const [c1, c2] = state.boards[board]!.columns.map(({ id }) => id) as [
      Id,
      Id,
    ];
    const into = (columnId: Id, gap: number, shownIds: Id[]) =>
      dropOperation(state, {
        source: { kind: "list", listId: two },
        target: { kind: "column", columnId },
        gap,
        shownIds,
      });
    expect(into(c1, 0, [one])).toEqual({
      kind: "moveList",
      listId: two,
      toColumnId: c1,
      toIndex: 0,
    });
    expect(into(c1, 1, [one])).toEqual({
      kind: "moveList",
      listId: two,
      toColumnId: c1,
      toIndex: 1,
    });
    // Alone in its own Column: above or below itself is where it is.
    expect(into(c2, 0, [two])).toBeNull();
    expect(into(c2, 1, [two])).toBeNull();
    // A Column that is gone.
    expect(into("gone", 0, [])).toBeNull();
  });

  it("moves a stacked List within its Column, and ignores a drop where it was", () => {
    const { state: start, board, one, two } = setup();
    const [c1] = start.boards[board]!.columns.map(({ id }) => id) as [Id];
    const state = apply(
      start,
      { kind: "moveList", listId: two, toColumnId: c1, toIndex: 1 },
      { newId: sequentialIds("x"), now: () => 1 },
    ).state;
    const drop = (gap: number) =>
      dropOperation(state, {
        source: { kind: "list", listId: one },
        target: { kind: "column", columnId: c1 },
        gap,
        shownIds: [one, two],
      });
    expect(drop(2)).toEqual({
      kind: "moveList",
      listId: one,
      toColumnId: c1,
      toIndex: 1,
    });
    expect(drop(0)).toBeNull();
    expect(drop(1)).toBeNull();
  });

  it("moves a Pile among the Piles, and ignores a drop where it was", () => {
    const { state } = apply(
      emptyState(),
      {
        kind: "addSource",
        source: { kind: "fake", name: "Wishlist", config: {} },
        rows: [],
      },
      { newId: () => "wishlist", now: () => 1 },
    );
    const drop = (gap: number) =>
      dropOperation(state, {
        source: { kind: "pile", pileId: "wishlist" },
        target: { kind: "piles" },
        gap,
        shownIds: [MY_PILE_ID, "wishlist"],
      });
    expect(drop(0)).toEqual({
      kind: "reorderPiles",
      pileId: "wishlist",
      toIndex: 0,
    });
    expect(drop(1)).toBeNull();
    expect(drop(2)).toBeNull();
  });

  it("ignores a Pile dropped beside itself when a hidden one is next to it", () => {
    const { state } = apply(
      emptyState(),
      {
        kind: "addSource",
        source: { kind: "fake", name: "Wishlist", config: {} },
        rows: [],
      },
      { newId: () => "wishlist", now: () => 1 },
    );
    // My pile is hidden, above the only Pile shown.
    for (const gap of [0, 1])
      expect(
        dropOperation(state, {
          source: { kind: "pile", pileId: "wishlist" },
          target: { kind: "piles" },
          gap,
          shownIds: ["wishlist"],
        }),
      ).toBeNull();
  });

  it("ignores a drop on a target of the wrong kind", () => {
    const { state, board, one } = setup();
    expect(
      dropOperation(state, {
        source: { kind: "list", listId: one },
        target: { kind: "list", listId: one },
        gap: 0,
        shownIds: [],
      }),
    ).toBeNull();
    expect(
      dropOperation(state, {
        source: { kind: "board", boardId: board },
        target: { kind: "board", boardId: board },
        gap: 0,
        shownIds: [],
      }),
    ).toBeNull();
  });
});
