import { describe, expect, it } from "vitest";
import {
  DROPDOWN_GAP_PX,
  DROPDOWN_MAX_HEIGHT_PX,
  dropdownPlace,
  dropdownSpan,
} from "./dropdownPlace.ts";

const view = { top: 0, bottom: 800 };

describe("dropdownPlace", () => {
  it("opens below its box at full height when it fits there", () => {
    expect(dropdownPlace({ top: 400, bottom: 420 }, view)).toEqual({
      side: "below",
      maxHeight: DROPDOWN_MAX_HEIGHT_PX,
    });
  });

  it("opens above a box near the window's bottom", () => {
    expect(dropdownPlace({ top: 760, bottom: 780 }, view)).toEqual({
      side: "above",
      maxHeight: DROPDOWN_MAX_HEIGHT_PX,
    });
  });

  it("takes the side with more room, and only that room, when it fits on neither", () => {
    const small = { top: 0, bottom: 300 };
    expect(dropdownPlace({ top: 100, bottom: 120 }, small)).toEqual({
      side: "below",
      maxHeight: 180 - 2 * DROPDOWN_GAP_PX,
    });
    expect(dropdownPlace({ top: 200, bottom: 220 }, small)).toEqual({
      side: "above",
      maxHeight: 200 - 2 * DROPDOWN_GAP_PX,
    });
  });

  it("counts only the part of the window that shows, as over a phone's keyboard", () => {
    const { side } = dropdownPlace(
      { top: 360, bottom: 380 },
      { top: 0, bottom: 400 },
    );
    expect(side).toBe("above");
  });
});

describe("dropdownSpan", () => {
  const window = { left: 0, right: 375 };

  it("is in line with a box that shows whole", () => {
    const box = { left: 50, width: 213 };
    expect(dropdownSpan(box, window)).toEqual(box);
  });

  it("moves into the window when its box is partly out of it, on either side", () => {
    expect(dropdownSpan({ left: 319, width: 213 }, window)).toEqual({
      left: 375 - DROPDOWN_GAP_PX - 213,
      width: 213,
    });
    expect(dropdownSpan({ left: -100, width: 213 }, window)).toEqual({
      left: DROPDOWN_GAP_PX,
      width: 213,
    });
  });

  it("is no wider than the window", () => {
    expect(dropdownSpan({ left: 10, width: 800 }, window)).toEqual({
      left: DROPDOWN_GAP_PX,
      width: 375 - 2 * DROPDOWN_GAP_PX,
    });
  });
});
