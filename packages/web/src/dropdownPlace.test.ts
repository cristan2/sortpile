import { describe, expect, it } from "vitest";
import {
  DROPDOWN_GAP_PX,
  DROPDOWN_MAX_HEIGHT_PX,
  dropdownPlace,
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
