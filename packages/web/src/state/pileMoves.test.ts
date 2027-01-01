import {
  apply,
  emptyState,
  MY_PILE_ID,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { dropOperation } from "./drops.ts";
import { moveToPile, pilesToMoveTo } from "./pileMoves.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

/** The Own piles "Articles" and "Games", the Source "Wishlist" with x, and a in My pile. */
function setup() {
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds as Id[];
  };
  const [articles] = run({ kind: "createPile", name: "Articles" }) as [Id];
  const [games] = run({ kind: "createPile", name: "Games" }) as [Id];
  const [wishlist, x] = run({
    kind: "addSource",
    source: { kind: "fake", name: "Wishlist", config: {} },
    rows: [{ text: "x" }],
  }) as [Id, Id];
  const [a] = run({ kind: "addItemsFromLines", text: "a" }) as [Id];
  run({ kind: "reorderPiles", pileId: games, toIndex: 0 });
  return { state, articles, games, wishlist, x, a };
}

describe("moving an Item to another Own pile (§4.9)", () => {
  it("offers the other Own piles, in the panel's order", () => {
    const { state, articles, games, wishlist, a, x } = setup();
    expect(pilesToMoveTo(state, a, MY_PILE_ID)).toEqual([games, articles]);
    expect(pilesToMoveTo(state, x, wishlist)).toEqual([]);
    expect(pilesToMoveTo(state, "gone", MY_PILE_ID)).toEqual([]);
  });

  it("makes one operation, and none where the Item can't go or already is", () => {
    const { state, articles, wishlist, a, x } = setup();
    const op = { kind: "moveItemsToPile", itemIds: [a], pileId: articles };
    expect(moveToPile(state, a, MY_PILE_ID, articles)).toEqual(op);
    for (const pileId of [MY_PILE_ID, wishlist, "gone"])
      expect(moveToPile(state, a, MY_PILE_ID, pileId)).toBeNull();
    expect(moveToPile(state, x, wishlist, articles)).toBeNull();
  });

  it("moves an Item that a Source delivers too only from its Own pile", () => {
    const { state, articles, games, wishlist, x } = setup();
    const both = {
      ...state,
      items: { ...state.items, [x]: { ...state.items[x]!, ownPileId: games } },
    };
    expect(pilesToMoveTo(both, x, wishlist)).toEqual([]);
    expect(moveToPile(both, x, wishlist, articles)).toBeNull();
    expect(pilesToMoveTo(both, x, games)).toEqual([MY_PILE_ID, articles]);
  });

  it("is what a drop of a row on a Pile does, and not of a Card", () => {
    const { state, articles, wishlist, a, x } = setup();
    const target = { kind: "pile", pileId: articles } as const;
    const drop = { target, gap: 0, shownIds: [] };
    expect(
      dropOperation(state, {
        ...drop,
        source: { kind: "item", itemId: a, pileId: MY_PILE_ID },
      }),
    ).toEqual(moveToPile(state, a, MY_PILE_ID, articles));
    expect(
      dropOperation(state, {
        ...drop,
        source: { kind: "item", itemId: x, pileId: wishlist },
      }),
    ).toBeNull();
    expect(
      dropOperation(state, { ...drop, source: { kind: "card", cardId: "c" } }),
    ).toBeNull();
  });
});
