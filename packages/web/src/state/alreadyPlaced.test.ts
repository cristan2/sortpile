import {
  apply,
  emptyState,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  alreadyPlaced,
  alreadyPlacedText,
  moveHereOperation,
  pickedPlaced,
  stillAsked,
} from "./alreadyPlaced.ts";
import { pileNames } from "./piles.ts";

const ctx: Context = { newId: sequentialIds("q"), now: () => 1 };
const HADES = "https://store.steampowered.com/app/1145360/";
const TUNIC = "https://store.steampowered.com/app/553420/";

/** A Board with Lists "Wishlist" (Hades, x) and "Next" (y), and a second Board with Tunic. */
function setup() {
  let state: State = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result;
  };
  const board = run({ kind: "createBoard", name: "Games" }).createdIds[0]!;
  const wishlist = run({ kind: "addList", boardId: board, title: "Wishlist" })
    .createdIds[0]!;
  const next = run({ kind: "addList", boardId: board, title: "Next" })
    .createdIds[0]!;
  run({ kind: "addItemsFromLines", text: `${HADES}\nx`, listId: wishlist });
  run({ kind: "addItemsFromLines", text: "y", listId: next });
  const other = run({ kind: "createBoard", name: "Other" }).createdIds[0]!;
  const far = run({ kind: "addList", boardId: other, title: "Far" })
    .createdIds[0]!;
  run({ kind: "addItemsFromLines", text: TUNIC, listId: far });
  const titles = (listId: Id) =>
    state.lists[listId]!.cardIds.map((id) => {
      const item = state.items[state.cards[id]!.itemId]!;
      return item.text ?? item.targetUrl;
    });
  return { run, get: () => state, other, wishlist, next, titles };
}

describe("alreadyPlaced", () => {
  it("asks nothing when every line got its Card, a Duplicate on another Board included", () => {
    const f = setup();
    const added = f.run({
      kind: "addItemsFromLines",
      text: `a\n${TUNIC}`,
      listId: f.next,
    });
    expect(alreadyPlaced(added.state, f.next, added.createdIds)).toBe(
      undefined,
    );
  });

  it("names the one Card and its List, and Move it here puts it where its line was", () => {
    const f = setup();
    const added = f.run({
      kind: "addItemsFromLines",
      text: `a\n${HADES}\nb`,
      listId: f.next,
    });
    const question = alreadyPlaced(added.state, f.next, added.createdIds)!;
    expect(alreadyPlacedText(f.get(), question)).toBe(
      "store.steampowered.com/app/1145360 is already on this Board, in Wishlist.",
    );
    expect(f.titles(f.next)).toEqual(["y", "a", "b"]);
    f.run(moveHereOperation(f.get(), question)!);
    expect(f.titles(f.next)).toEqual(["y", "a", HADES, "b"]);
    expect(f.titles(f.wishlist)).toEqual(["x"]);
  });

  it("counts several, moves them in line order, and each Card once", () => {
    const f = setup();
    f.run({ kind: "addItemsFromLines", text: TUNIC, listId: f.wishlist });
    const added = f.run({
      kind: "addItemsFromLines",
      text: `${TUNIC}\n${HADES}\n${HADES}\nc`,
      listId: f.next,
    });
    const question = alreadyPlaced(added.state, f.next, added.createdIds)!;
    expect(question.placedCardIds).toHaveLength(2);
    expect(alreadyPlacedText(f.get(), question)).toBe(
      "2 of these are already on this Board",
    );
    f.run(moveHereOperation(f.get(), question)!);
    expect(f.titles(f.next)).toEqual(["y", TUNIC, HADES, "c"]);
    expect(f.titles(f.wishlist)).toEqual(["x"]);
  });

  it("moves to the end when every line was placed, within the same List too", () => {
    const f = setup();
    const added = f.run({
      kind: "addItemsFromLines",
      text: HADES,
      listId: f.wishlist,
    });
    const question = alreadyPlaced(added.state, f.wishlist, added.createdIds)!;
    expect(f.titles(f.wishlist)).toEqual([HADES, "x"]);
    f.run(moveHereOperation(f.get(), question)!);
    expect(f.titles(f.wishlist)).toEqual(["x", HADES]);
  });

  it("leaves out a Card deleted since, and makes nothing when none is left", () => {
    const f = setup();
    const added = f.run({
      kind: "addItemsFromLines",
      text: HADES,
      listId: f.next,
    });
    const question = alreadyPlaced(added.state, f.next, added.createdIds)!;
    f.run({ kind: "deleteCard", cardId: question.placedCardIds[0]! });
    expect(moveHereOperation(f.get(), question)).toBeNull();
  });

  it("ends when the Card that placed the line went to another Board with its List", () => {
    const f = setup();
    const added = f.run({
      kind: "addItemsFromLines",
      text: `${HADES}\nz`,
      listId: f.next,
    });
    const question = alreadyPlaced(added.state, f.next, added.createdIds)!;
    f.run({
      kind: "moveListToBoard",
      listId: f.wishlist,
      toBoardId: f.other,
    });
    expect(stillAsked(f.get(), question)).toBe(false);
    expect(moveHereOperation(f.get(), question)).toBeNull();
  });

  it("ends with the add: once an undo takes its Items back, Move it here makes nothing", () => {
    const f = setup();
    const before = f.get();
    const added = f.run({
      kind: "addItemsFromLines",
      text: HADES,
      listId: f.next,
    });
    const question = alreadyPlaced(added.state, f.next, added.createdIds)!;
    expect(stillAsked(added.state, question)).toBe(true);
    // The state the undo of the add returns to.
    expect(stillAsked(before, question)).toBe(false);
    expect(moveHereOperation(before, question)).toBeNull();
  });
});

describe("pickedPlaced", () => {
  it("asks about a picked Item Placed on this Board, itself or by a Duplicate, and moves its Card to the end", () => {
    const f = setup();
    const copy = f.run({ kind: "addItemsFromLines", text: HADES })
      .createdIds[0]!;
    const question = pickedPlaced(f.get(), f.next, copy)!;
    expect(alreadyPlacedText(f.get(), question)).toContain("in Wishlist.");
    f.run(moveHereOperation(f.get(), question)!);
    expect(f.titles(f.next)).toEqual(["y", HADES]);
    expect(f.titles(f.wishlist)).toEqual(["x"]);
  });

  it("asks nothing about an Item with no Card here, on another Board included", () => {
    const f = setup();
    const tunic = Object.values(f.get().items).find(
      (item) => item.targetUrl === TUNIC,
    )!;
    expect(pickedPlaced(f.get(), f.next, tunic.id)).toBe(undefined);
  });

  it("ends when its Card is gone, though the Item stays", () => {
    const f = setup();
    const card = f.get().cards[f.get().lists[f.wishlist]!.cardIds[0]!]!;
    const question = pickedPlaced(f.get(), f.next, card.itemId)!;
    expect(stillAsked(f.get(), question)).toBe(true);
    f.run({ kind: "deleteCard", cardId: card.id });
    expect(stillAsked(f.get(), question)).toBe(false);
  });
});

describe("pileNames", () => {
  it("names My pile first, then the Sources oldest first, each once", () => {
    let clock = 0;
    const timed: Context = { newId: sequentialIds("p"), now: () => ++clock };
    let state = emptyState();
    for (const name of ["GOG library", "Steam wishlist"]) {
      state = apply(
        state,
        {
          kind: "addSource",
          source: { kind: "fake", name, config: {} },
          rows: [{ targetUrl: HADES }],
        },
        timed,
      ).state;
    }
    const added = apply(
      state,
      { kind: "addItemsFromLines", text: HADES },
      timed,
    );
    const ids = Object.keys(added.state.items).reverse();
    expect(pileNames(added.state, ids)).toEqual([
      "My pile",
      "GOG library",
      "Steam wishlist",
    ]);
    expect(pileNames(added.state, [])).toEqual([]);
  });
});
