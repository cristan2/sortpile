import { describe, expect, it } from "vitest";
import {
  autoScrollStep,
  contains,
  indicatorBox,
  insertionIndex,
  pastThreshold,
  zoneAt,
  type Box,
} from "./geometry.ts";

const box = (
  left: number,
  top: number,
  right: number,
  bottom: number,
): Box => ({
  left,
  top,
  right,
  bottom,
});

/** Three Cards 20 px tall with 10 px gaps, from y = 100. */
const cards = [
  box(0, 100, 200, 120),
  box(0, 130, 200, 150),
  box(0, 160, 200, 180),
];
const container = box(0, 90, 200, 300);

describe("contains and zoneAt", () => {
  it("counts the edges as inside", () => {
    expect(contains(box(0, 0, 10, 10), { x: 10, y: 0 })).toBe(true);
    expect(contains(box(0, 0, 10, 10), { x: 11, y: 5 })).toBe(false);
  });

  it("finds the zone under the point, or -1", () => {
    const zones = [box(0, 0, 100, 100), box(110, 0, 210, 100)];
    expect(zoneAt(zones, { x: 150, y: 50 })).toBe(1);
    expect(zoneAt(zones, { x: 105, y: 50 })).toBe(-1);
  });
});

describe("pastThreshold", () => {
  it("starts a drag only once the pointer has moved the threshold", () => {
    expect(pastThreshold({ x: 0, y: 0 }, { x: 3, y: 3 }, 5)).toBe(false);
    expect(pastThreshold({ x: 0, y: 0 }, { x: 3, y: 4 }, 5)).toBe(true);
  });
});

describe("insertionIndex", () => {
  it("changes gap at each item's midpoint", () => {
    expect(insertionIndex(cards, { x: 50, y: 95 }, "vertical")).toBe(0);
    expect(insertionIndex(cards, { x: 50, y: 109 }, "vertical")).toBe(0);
    expect(insertionIndex(cards, { x: 50, y: 111 }, "vertical")).toBe(1);
    expect(insertionIndex(cards, { x: 50, y: 155 }, "vertical")).toBe(2);
    expect(insertionIndex(cards, { x: 50, y: 250 }, "vertical")).toBe(3);
  });

  it("reads x for a horizontal zone", () => {
    const lists = [box(0, 0, 100, 500), box(110, 0, 210, 500)];
    expect(insertionIndex(lists, { x: 40, y: 400 }, "horizontal")).toBe(0);
    expect(insertionIndex(lists, { x: 170, y: 0 }, "horizontal")).toBe(2);
  });

  it("is 0 in an empty zone", () => {
    expect(insertionIndex([], { x: 0, y: 0 }, "vertical")).toBe(0);
  });
});

describe("indicatorBox", () => {
  it("sits halfway between two items, across the container", () => {
    expect(indicatorBox(container, cards, 1, "vertical", 2)).toEqual(
      box(0, 124, 200, 126),
    );
  });

  it("sits on the first item's top, and the last item's bottom", () => {
    expect(indicatorBox(container, cards, 0, "vertical", 2).top).toBe(99);
    expect(indicatorBox(container, cards, 3, "vertical", 2).top).toBe(179);
  });

  it("stays inside the container when the gap is scrolled out", () => {
    const scrolled = cards.map((c) => ({
      ...c,
      top: c.top - 100,
      bottom: c.bottom - 100,
    }));
    expect(indicatorBox(container, scrolled, 0, "vertical", 2).top).toBe(90);
  });

  it("sits at the container's start when the zone is empty", () => {
    expect(indicatorBox(container, [], 0, "horizontal", 4)).toEqual(
      box(0, 90, 4, 300),
    );
  });
});

describe("autoScrollStep", () => {
  const scroller = box(0, 0, 400, 300);

  it("is 0 away from the edges and outside the scroller", () => {
    expect(
      autoScrollStep(scroller, { x: 200, y: 150 }, "vertical", 40, 20),
    ).toBe(0);
    expect(autoScrollStep(scroller, { x: 500, y: 5 }, "vertical", 40, 20)).toBe(
      0,
    );
  });

  it("scrolls faster nearer an edge, towards that edge", () => {
    expect(autoScrollStep(scroller, { x: 200, y: 0 }, "vertical", 40, 20)).toBe(
      -20,
    );
    expect(
      autoScrollStep(scroller, { x: 200, y: 20 }, "vertical", 40, 20),
    ).toBe(-10);
    expect(
      autoScrollStep(scroller, { x: 390, y: 150 }, "horizontal", 40, 20),
    ).toBe(15);
    expect(
      autoScrollStep(scroller, { x: 360, y: 150 }, "horizontal", 40, 20),
    ).toBe(0);
  });
});
