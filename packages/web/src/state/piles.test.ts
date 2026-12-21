import {
  apply,
  emptyState,
  MY_PILE_ID,
  placedItemIds,
  sequentialIds,
  type Context,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { cardCount, piles } from "./piles.ts";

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

describe("piles", () => {
  it("shows Everything else even when it is empty", () => {
    expect(piles(emptyState())).toEqual([
      { id: MY_PILE_ID, name: "Everything else", items: [] },
    ]);
  });

  it("keeps Everything else in the order the Items were added, however they are keyed", () => {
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

  it("lists one Pile per Source after Everything else, oldest Source first, its Items in Pile order", () => {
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
