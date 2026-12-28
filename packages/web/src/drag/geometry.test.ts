import { describe, expect, it } from "vitest";
import {
  autoScrollStep,
  clip,
  contains,
  firstShown,
  indicatorBox,
  gapAt,
  pastThreshold,
  withoutSides,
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

  it("finds the zone under the point, if any", () => {
    const zones = [
      { name: "one", box: box(0, 0, 100, 100) },
      { name: "two", box: box(110, 0, 210, 100) },
    ];
    expect(zoneAt(zones, { x: 150, y: 50 })?.name).toBe("two");
    expect(zoneAt(zones, { x: 105, y: 50 })).toBeUndefined();
  });

  it("finds the innermost of nested zones, whatever their order", () => {
    const outer = { name: "board", box: box(0, 0, 300, 100) };
    const inner = { name: "column", box: box(20, 0, 120, 100) };
    expect(zoneAt([outer, inner], { x: 50, y: 50 })?.name).toBe("column");
    expect(zoneAt([inner, outer], { x: 50, y: 50 })?.name).toBe("column");
    expect(zoneAt([inner, outer], { x: 10, y: 50 })?.name).toBe("board");
  });
});

describe("withoutSides", () => {
  it("leaves out a strip along each side, at most a quarter of the width", () => {
    expect(withoutSides(box(0, 0, 200, 50), 40)).toEqual(box(40, 0, 160, 50));
    expect(withoutSides(box(0, 0, 100, 50), 40)).toEqual(box(25, 0, 75, 50));
  });
});

describe("clip", () => {
  it("keeps the part of a box inside another", () => {
    expect(clip(box(0, 0, 200, 100), box(50, 10, 400, 80))).toEqual(
      box(50, 10, 200, 80),
    );
  });

  it("contains no point when the box is wholly outside, as a Column scrolled out of view", () => {
    const hidden = clip(box(-300, 0, -10, 100), box(0, 0, 800, 100));
    expect(contains(hidden, { x: -100, y: 50 })).toBe(false);
    expect(contains(hidden, { x: 0, y: 50 })).toBe(false);
  });
});

describe("pastThreshold", () => {
  it("starts a drag only once the pointer has moved the threshold", () => {
    expect(pastThreshold({ x: 0, y: 0 }, { x: 3, y: 3 }, 5)).toBe(false);
    expect(pastThreshold({ x: 0, y: 0 }, { x: 3, y: 4 }, 5)).toBe(true);
  });
});

describe("gapAt", () => {
  it("changes gap at each entry's midpoint", () => {
    expect(gapAt(cards, { x: 50, y: 95 }, "vertical")).toBe(0);
    expect(gapAt(cards, { x: 50, y: 109 }, "vertical")).toBe(0);
    expect(gapAt(cards, { x: 50, y: 111 }, "vertical")).toBe(1);
    expect(gapAt(cards, { x: 50, y: 155 }, "vertical")).toBe(2);
    expect(gapAt(cards, { x: 50, y: 250 }, "vertical")).toBe(3);
  });

  it("reads x for a horizontal zone", () => {
    const lists = [box(0, 0, 100, 500), box(110, 0, 210, 500)];
    expect(gapAt(lists, { x: 40, y: 400 }, "horizontal")).toBe(0);
    expect(gapAt(lists, { x: 170, y: 0 }, "horizontal")).toBe(2);
  });

  it("is 0 in an empty zone", () => {
    expect(gapAt([], { x: 0, y: 0 }, "vertical")).toBe(0);
  });
});

describe("indicatorBox", () => {
  it("sits halfway between two entries, across the container", () => {
    expect(indicatorBox(container, cards, 1, "vertical", 2)).toEqual(
      box(0, 124, 200, 126),
    );
  });

  it("sits on the first entry's top, and the last entry's bottom", () => {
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

describe("firstShown", () => {
  const view = box(100, 0, 400, 500);
  const column = (left: number) => box(left, 0, left + 200, 500);

  it("finds the leftmost box that shows whole, not one scrolled partly out", () => {
    expect(firstShown([column(-60), column(150), column(360)], view)).toBe(1);
    // Two show whole.
    const narrow = [box(100, 0, 200, 9), box(210, 0, 310, 9)];
    expect(firstShown(narrow, view)).toBe(0);
  });

  it("counts a box a fraction of a pixel out as whole", () => {
    expect(firstShown([column(99.6), column(150)], view)).toBe(0);
  });

  it("finds the one that shows most when none shows whole", () => {
    expect(firstShown([column(-50), column(160 + 60)], view)).toBe(1);
    expect(firstShown([column(80), column(290)], view)).toBe(0);
  });

  it("finds none when none shows", () => {
    expect(firstShown([column(-150), column(400)], view)).toBeUndefined();
    expect(firstShown([], view)).toBeUndefined();
  });
});
