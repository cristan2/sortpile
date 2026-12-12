import { describe, expect, it } from "vitest";
import { PAGE_TYPE_TABLE, typeOfPage } from "./page-type.ts";

describe("typeOfPage", () => {
  it("maps JSON-LD types through the fixed table", () => {
    expect(PAGE_TYPE_TABLE).toEqual({
      Product: "product",
      ProductGroup: "product",
      IndividualProduct: "product",
      VideoGame: "game",
      VideoGameSeries: "game",
      Movie: "film",
      Book: "book",
    });
    expect(typeOfPage("VideoGame", {})).toBe("game");
    expect(typeOfPage("Movie", {})).toBe("film");
  });

  it("falls back to the owner's mappings, and gives nothing for an unknown type", () => {
    expect(typeOfPage("Recipe", { Recipe: "other" })).toBe("other");
    expect(typeOfPage("Recipe", {})).toBeUndefined();
    expect(typeOfPage("toString", {})).toBeUndefined();
  });

  it("lets the table win over a mapping", () => {
    expect(typeOfPage("Movie", { Movie: "book" })).toBe("film");
  });
});
