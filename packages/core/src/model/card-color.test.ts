import { describe, expect, it } from "vitest";
import {
  CARD_COLOR_PRESETS,
  contrastRatio,
  isCardColor,
  textColorOn,
  WCAG_AA_CONTRAST,
} from "./card-color.ts";

describe("isCardColor", () => {
  it("takes the presets' names and a lowercase #rrggbb", () => {
    for (const preset of CARD_COLOR_PRESETS)
      expect(isCardColor(preset)).toBe(true);
    expect(isCardColor("#1a2b3c")).toBe(true);
  });

  it("refuses anything else", () => {
    for (const value of [
      "wheat",
      "#1A2B3C",
      "#abc",
      "#1a2b3c4d",
      "1a2b3c",
      "",
      3,
      null,
    ])
      expect(isCardColor(value)).toBe(false);
  });
});

describe("textColorOn", () => {
  it("answers black or white, whichever contrasts more", () => {
    expect(textColorOn("#000000")).toBe("#ffffff");
    expect(textColorOn("#ffffff")).toBe("#000000");
    expect(textColorOn("#ffff00")).toBe("#000000");
    expect(textColorOn("#0000ff")).toBe("#ffffff");
  });

  it("turns at mid-grey: #757575 takes white, #767676 black", () => {
    // The luminance where black and white contrast equally is about 0.179, between these two.
    expect(textColorOn("#757575")).toBe("#ffffff");
    expect(textColorOn("#767676")).toBe("#000000");
    expect(textColorOn("#808080")).toBe("#000000");
  });

  it("always reaches AA", () => {
    for (let v = 0; v < 256; v += 5) {
      const h = v.toString(16).padStart(2, "0");
      for (const hex of [
        `#${h}${h}${h}`,
        `#${h}0000`,
        `#00${h}00`,
        `#0000${h}`,
      ] as const)
        expect(contrastRatio(hex, textColorOn(hex))).toBeGreaterThanOrEqual(
          WCAG_AA_CONTRAST,
        );
    }
  });
});
