import { describe, expect, it } from "vitest";
import { addedText } from "./addItems.ts";

describe("addedText", () => {
  it("says how many Items went to which List", () => {
    expect(addedText(5, "RPGs", 0)).toBe("Added 5 Items to RPGs.");
    expect(addedText(1, "RPGs", 0)).toBe("Added 1 Item to RPGs.");
  });

  it("says how many Duplicates were left out", () => {
    expect(addedText(2, "RPGs", 1)).toBe(
      "Added 2 Items to RPGs. 1 Duplicate was left out.",
    );
    expect(addedText(2, "RPGs", 3)).toBe(
      "Added 2 Items to RPGs. 3 Duplicates were left out.",
    );
  });
});
