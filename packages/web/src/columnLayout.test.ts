import { describe, expect, it } from "vitest";
import {
  LIST_MIN_CARDS_HEIGHT_PX,
  LIST_SHRINK_FLOOR_PX,
  shareColumnHeight,
  type ListMeasure,
} from "./columnLayout.ts";

const HEADER = 30;
const FOOT = 28;
const GAP = 8;

const list = (id: string, cards: number, collapsed = false): ListMeasure => ({
  id,
  header: HEADER,
  foot: collapsed ? 0 : FOOT,
  cards: collapsed ? 0 : cards,
  collapsed,
});

/** The height a Column needs to give each open List `cards` room, with its headers and gaps. */
const columnFor = (...rooms: number[]) =>
  rooms.reduce((sum, cards) => sum + HEADER + FOOT + cards, 0) +
  GAP * (rooms.length - 1);

const rooms = (height: number, lists: ListMeasure[], keepOpen?: string) =>
  Object.fromEntries(shareColumnHeight(height, GAP, lists, keepOpen));

describe("the Lists of a Column share its height (§7.12)", () => {
  it("gives each List all it needs when everything fits", () => {
    expect(rooms(1000, [list("a", 50), list("b", 200)])).toEqual({
      a: { cards: 50, shrunk: false },
      b: { cards: 200, shrunk: false },
    });
  });

  it("shares the spare height equally among the Lists that need more, after their minimum", () => {
    const min = LIST_MIN_CARDS_HEIGHT_PX;
    // Room for each minimum and 100 more: 50 apiece.
    const height = columnFor(min, min, 40) + 100;
    expect(
      rooms(height, [list("a", 2000), list("b", 2000), list("c", 40)]),
    ).toEqual({
      a: { cards: min + 50, shrunk: false },
      b: { cards: min + 50, shrunk: false },
      c: { cards: 40, shrunk: false },
    });
  });

  it("gives what one List can't use to the others", () => {
    const min = LIST_MIN_CARDS_HEIGHT_PX;
    const height = columnFor(min, min) + 300;
    expect(rooms(height, [list("a", 2000), list("b", min + 20)])).toEqual({
      a: { cards: min + 280, shrunk: false },
      b: { cards: min + 20, shrunk: false },
    });
  });

  it("shrinks the lowest List first, then the one above it, the top List last", () => {
    const min = LIST_MIN_CARDS_HEIGHT_PX;
    // The bottom List can keep only part of its minimum.
    const partly = columnFor(min, min, min) - 40;
    expect(
      rooms(partly, [list("a", 2000), list("b", 2000), list("c", 2000)]),
    ).toEqual({
      a: { cards: min, shrunk: false },
      b: { cards: min, shrunk: false },
      c: { cards: min - 40, shrunk: false },
    });
    // Room for two open Lists and a header: the bottom one shrinks to it.
    const two = columnFor(min, min) + GAP + HEADER;
    expect(
      rooms(two, [list("a", 2000), list("b", 2000), list("c", 2000)]),
    ).toEqual({
      a: { cards: min, shrunk: false },
      b: { cards: min, shrunk: false },
      c: { cards: 0, shrunk: true },
    });
    // Room for one open List and two headers.
    const one = columnFor(min) + 2 * (GAP + HEADER) + 10;
    expect(
      rooms(one, [list("a", 2000), list("b", 2000), list("c", 2000)]),
    ).toEqual({
      a: { cards: min + 10, shrunk: false },
      b: { cards: 0, shrunk: true },
      c: { cards: 0, shrunk: true },
    });
  });

  it("shrinks a List to its header rather than leave it a sliver of a Card", () => {
    const min = LIST_MIN_CARDS_HEIGHT_PX;
    const height = columnFor(min, LIST_SHRINK_FLOOR_PX - 1);
    expect(rooms(height, [list("a", 2000), list("b", 2000)])).toEqual({
      // What the bottom List gave up beyond the lack goes to the top one.
      a: { cards: min + FOOT + LIST_SHRINK_FLOOR_PX - 1, shrunk: false },
      b: { cards: 0, shrunk: true },
    });
  });

  it("keeps the List the app must show a Card in open longest", () => {
    const min = LIST_MIN_CARDS_HEIGHT_PX;
    const height = columnFor(min) + 2 * (GAP + HEADER);
    expect(
      rooms(height, [list("a", 2000), list("b", 2000), list("c", 2000)], "c"),
    ).toEqual({
      a: { cards: 0, shrunk: true },
      b: { cards: 0, shrunk: true },
      c: { cards: min, shrunk: false },
    });
  });

  it("gives a collapsed List its header alone, and its room to the others", () => {
    const height = columnFor(500) + GAP + HEADER;
    expect(rooms(height, [list("a", 0, true), list("b", 2000)])).toEqual({
      b: { cards: 500, shrunk: false },
    });
  });

  it("gives a List alone in its Column the whole height, as before Columns", () => {
    expect(rooms(columnFor(400), [list("a", 2000)])).toEqual({
      a: { cards: 400, shrunk: false },
    });
  });

  it("rounds rooms down, so the Lists never add up to more than the Column", () => {
    const height = columnFor(0, 0) + 2 * LIST_MIN_CARDS_HEIGHT_PX + 0.9;
    const result = rooms(height, [list("a", 2000), list("b", 2000)]);
    expect(result["a"]!.cards + result["b"]!.cards).toBeLessThanOrEqual(
      2 * LIST_MIN_CARDS_HEIGHT_PX,
    );
  });

  it("gives a List that fits exactly what it needs, fraction included, so it doesn't scroll", () => {
    expect(rooms(1000, [list("a", 39.5), list("b", 63.25)])).toEqual({
      a: { cards: 39.5, shrunk: false },
      b: { cards: 63.25, shrunk: false },
    });
  });
});
