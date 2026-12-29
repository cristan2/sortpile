import {
  apply,
  emptyState,
  MY_PILE_ID,
  sequentialIds,
  type Context,
  type Item,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { cardPilesOf, sameCardPiles } from "./pileMarks.ts";

const HADES = "https://example.com/hades";
const TUNIC = "https://example.com/tunic";

/** Sources of these names, in this order, each holding Hades, and "Wishlist" Tunic too. */
function sources(...names: string[]) {
  let clock = 0;
  const ctx: Context = { newId: sequentialIds("m"), now: () => ++clock };
  let state = emptyState();
  const run = (op: Operation) => (state = apply(state, op, ctx).state);
  for (const name of names)
    run({
      kind: "addSource",
      source: { kind: "fake", name, config: {} },
      rows: [
        { targetUrl: HADES },
        ...(name === "Wishlist" ? [{ targetUrl: TUNIC }] : []),
      ],
    });
  return { get: () => state, run };
}

const sourceId = (state: State, name: string) =>
  Object.values(state.sources).find((source) => source.name === name)!.id;
/** The Item of a Pile with this Target URL. */
const itemIn = (state: State, pile: string, url = HADES): Item =>
  Object.values(state.items).find(
    (item) =>
      item.targetUrl === url &&
      item.origins.some(({ sourceId: id }) => id === sourceId(state, pile)),
  )!;
const tooltipLines = (state: State, item: Item) =>
  cardPilesOf(state)(item).tooltip.split("\n");

describe("cardPilesOf (§5.6.4)", () => {
  it("names the one Pile of an Item without Duplicates", () => {
    const state = sources("Wishlist", "GOG library").get();
    const piles = cardPilesOf(state)(itemIn(state, "Wishlist", TUNIC));
    expect(piles.markColors).toEqual([undefined]);
    expect(piles.tooltip).toBe("In Wishlist");
    expect(piles.label).toBe("In Wishlist");
  });

  it("puts the Item's own Pile first, then its Duplicates' in the panel's order", () => {
    const { get, run } = sources("Wishlist", "GOG library");
    run({ kind: "addItemsFromLines", text: HADES });
    const item = itemIn(get(), "GOG library");
    expect(tooltipLines(get(), item)).toEqual([
      "In GOG library",
      "Duplicate in My pile",
      "Duplicate in Wishlist",
    ]);
    expect(cardPilesOf(get())(item).label).toBe(
      "In GOG library. Duplicates in My pile, Wishlist",
    );
  });

  it("names a Pile that holds both the Item and a Duplicate once, and says so", () => {
    const { get, run } = sources();
    run({ kind: "addItemsFromLines", text: `${HADES}\n${HADES}` });
    const [item] = Object.values(get().items);
    expect(Object.keys(get().items)).toHaveLength(2);
    expect(tooltipLines(get(), item!)).toEqual([
      "In My pile (with a Duplicate)",
    ]);
    expect(cardPilesOf(get())(item!).label).toBe(
      "In My pile (with a Duplicate)",
    );
  });

  it("shows 3 marks at most, and names every Pile in the tooltip and the label", () => {
    const state = sources("A", "B", "C", "D", "E").get();
    const item = itemIn(state, "A");
    expect(cardPilesOf(state)(item).markColors).toHaveLength(3);
    expect(tooltipLines(state, item)).toEqual([
      "In A",
      "Duplicate in B",
      "Duplicate in C",
      "Duplicate in D",
      "Duplicate in E",
    ]);
    expect(cardPilesOf(state)(item).label).toBe(
      "In A. Duplicates in B, C, D, E",
    );
  });

  it("gives each mark its Pile's colour", () => {
    const { get, run } = sources("Wishlist");
    run({ kind: "addItemsFromLines", text: HADES });
    run({ kind: "setPileColor", pileId: MY_PILE_ID, color: "blue" });
    const { markColors } = cardPilesOf(get())(itemIn(get(), "Wishlist"));
    expect(markColors).toEqual([undefined, "var(--color-mark-blue)"]);
  });
});

describe("sameCardPiles", () => {
  it("tells a renamed or recoloured Pile from an unrelated change", () => {
    const { get, run } = sources("Wishlist");
    const id = sourceId(get(), "Wishlist");
    const itemId = itemIn(get(), "Wishlist").id;
    const piles = () => cardPilesOf(get())(get().items[itemId]!);
    const before = piles();
    run({ kind: "createBoard", name: "Games" });
    expect(sameCardPiles(before, piles())).toBe(true);
    run({ kind: "setPileColor", pileId: id, color: "red" });
    const red = piles();
    expect(sameCardPiles(before, red)).toBe(false);
    run({ kind: "renameSource", sourceId: id, name: "Wanted" });
    expect(sameCardPiles(red, piles())).toBe(false);
  });
});
