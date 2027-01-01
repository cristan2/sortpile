import {
  MY_PILE_ID,
  apply,
  emptyState,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { moveToEnd, moveWithinList, targetLists } from "./cardMoves.ts";

/** A Board of three Columns: List "one" (Cards a, b, c); "two" (Card d) over "three"; "four". */
function setup() {
  const ctx: Context = { newId: sequentialIds(), now: () => 1 };
  let state: State = emptyState();
  const run = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const boardId = run({ kind: "createBoard", name: "Games" })[0]!;
  const [one, two, three, four] = ["one", "two", "three", "four"].map(
    (title) => run({ kind: "addList", boardId, title })[0]!,
  ) as [Id, Id, Id, Id];
  const toColumnId = state.boards[boardId]!.columns[1]!.id;
  run({ kind: "moveList", listId: three, toColumnId, toIndex: 1 });
  run({ kind: "addItemsFromLines", text: "a\nb\nc", listId: one });
  run({ kind: "addItemsFromLines", text: "d", listId: two });
  const url = "https://store.example/hades";
  const [loose, copy] = [url, url].map(
    (text) => run({ kind: "addItemsFromLines", text })[0]!,
  ) as [Id, Id];
  return {
    get state() {
      return state;
    },
    get board() {
      return state.boards[boardId]!;
    },
    run,
    lists: { one, two, three, four },
    cards: state.lists[one]!.cardIds as [Id, Id, Id],
    loose,
    copy,
  };
}

describe("targetLists", () => {
  it("gives the Lists of the Column on that side of a Card's, top to bottom", () => {
    const { board, lists } = setup();
    const from = (listId: Id) => ({ kind: "card", listId }) as const;
    expect(targetLists(board, from(lists.one), "right")).toEqual([
      lists.two,
      lists.three,
    ]);
    expect(targetLists(board, from(lists.three), "left")).toEqual([lists.one]);
    expect(targetLists(board, from(lists.three), "right")).toEqual([
      lists.four,
    ]);
  });

  it("gives none past the Board's edges, or for a List it doesn't hold", () => {
    const { board, lists } = setup();
    const from = (listId: Id) => ({ kind: "card", listId }) as const;
    expect(targetLists(board, from(lists.one), "left")).toEqual([]);
    expect(targetLists(board, from(lists.four), "right")).toEqual([]);
    expect(targetLists(board, from("gone"), "right")).toEqual([]);
  });

  it("gives an Item the Lists of the Column it starts at, to the right only", () => {
    const { board, lists } = setup();
    const at = (index: number) =>
      ({ kind: "item", columnId: board.columns[index]!.id }) as const;
    expect(targetLists(board, at(0), "right")).toEqual([lists.one]);
    expect(targetLists(board, at(1), "right")).toEqual([
      lists.two,
      lists.three,
    ]);
    expect(targetLists(board, at(0), "left")).toEqual([]);
  });
});

describe("moveToEnd", () => {
  it("moves a Card after the last one of the List", () => {
    const { state, lists, cards } = setup();
    expect(
      moveToEnd(state, { kind: "card", cardId: cards[0] }, lists.two),
    ).toEqual({
      kind: "moveCard",
      cardId: cards[0],
      toListId: lists.two,
      toIndex: 1,
    });
  });

  it("places an Item, but not one that is Placed, itself or by a Duplicate", () => {
    const s = setup();
    const item = (itemId: Id) =>
      ({ kind: "item", itemId, pileId: MY_PILE_ID }) as const;
    const op = moveToEnd(s.state, item(s.loose), s.lists.one);
    expect(op).toEqual({
      kind: "placeItem",
      itemId: s.loose,
      listId: s.lists.one,
      index: 3,
    });
    s.run(op!);
    expect(moveToEnd(s.state, item(s.loose), s.lists.two)).toBeNull();
    expect(moveToEnd(s.state, item(s.copy), s.lists.two)).toBeNull();
  });

  it("does nothing with a List, Card or Item that is gone", () => {
    const { state, lists, cards } = setup();
    expect(
      moveToEnd(state, { kind: "card", cardId: cards[0] }, "gone"),
    ).toBeNull();
    expect(
      moveToEnd(state, { kind: "card", cardId: "gone" }, lists.two),
    ).toBeNull();
    expect(
      moveToEnd(
        state,
        { kind: "item", itemId: "gone", pileId: MY_PILE_ID },
        lists.two,
      ),
    ).toBeNull();
  });
});

describe("moveWithinList", () => {
  it("moves a Card one place, and stops at the List's ends", () => {
    const s = setup();
    const [a, b, c] = s.cards;
    const order = () => s.state.lists[s.lists.one]!.cardIds;
    s.run(moveWithinList(s.state, a, order(), 1)!);
    expect(order()).toEqual([b, a, c]);
    s.run(moveWithinList(s.state, c, order(), -1)!);
    expect(order()).toEqual([b, c, a]);
    expect(moveWithinList(s.state, a, order(), 1)).toBeNull();
    expect(moveWithinList(s.state, b, order(), -1)).toBeNull();
  });

  it("passes the next Card shown when some are hidden", () => {
    const s = setup();
    const [a, b, c] = s.cards;
    const order = () => s.state.lists[s.lists.one]!.cardIds;
    s.run(moveWithinList(s.state, a, [a, c], 1)!);
    expect(order()).toEqual([b, c, a]);
    s.run(moveWithinList(s.state, a, [c, a], -1)!);
    expect(order()).toEqual([b, a, c]);
  });
});
