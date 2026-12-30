import { shareLifetimes } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  endingLinksText,
  lifetimeLabels,
  MS_PER_MINUTE,
  timeLeft,
} from "./text.ts";

describe("the text of Share links", () => {
  it.each([
    [0, "0 min left"],
    [0.5, "1 min left"],
    [59, "59 min left"],
    [60, "1 h left"],
    [719, "11 h 59 min left"],
    [24 * 60, "1 day left"],
    [51 * 60 + 5, "2 days 3 h left"],
    [168 * 60, "7 days left"],
  ])("says the time left of %d minutes", (minutes, text) => {
    expect(timeLeft(minutes * MS_PER_MINUTE)).toBe(text);
  });

  it("names every lifetime", () => {
    expect(shareLifetimes.map((hours) => lifetimeLabels[hours])).toEqual([
      "1 hour",
      "12 hours",
      "1 day",
      "3 days",
      "1 week",
    ]);
  });

  it("says how many links go with a Board", () => {
    expect(endingLinksText(0)).toBe("");
    expect(endingLinksText(1)).toBe(" Its Share link will stop working.");
    expect(endingLinksText(2)).toBe(" Its 2 Share links will stop working.");
  });
});
