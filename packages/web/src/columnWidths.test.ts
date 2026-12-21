import { describe, expect, it } from "vitest";
import {
  clampColumnWidth,
  COLUMN_WIDTH_DEFAULT,
  COLUMN_WIDTH_MAX,
  COLUMN_WIDTH_MIN,
  parseColumnWidths,
  pruneColumnWidths,
} from "./columnWidths.ts";

describe("the Columns' widths", () => {
  it("stay within their limits, in whole pixels", () => {
    expect(clampColumnWidth(100)).toBe(COLUMN_WIDTH_MIN);
    expect(clampColumnWidth(10_000)).toBe(COLUMN_WIDTH_MAX);
    expect(clampColumnWidth(300.4)).toBe(300);
    expect(clampColumnWidth(Number.NaN)).toBe(COLUMN_WIDTH_DEFAULT);
  });

  it("are read back as a map, leaving out what isn't a number", () => {
    expect(parseColumnWidths(null)).toEqual({});
    expect(parseColumnWidths("nonsense")).toEqual({});
    expect(parseColumnWidths("[1]")).toEqual({});
    expect(parseColumnWidths('{"a":400,"b":"x","c":9000}')).toEqual({
      a: 400,
      c: COLUMN_WIDTH_MAX,
    });
  });

  it("lose the entries of Columns that no longer exist", () => {
    const widths = { a: 400, b: 500 };
    expect(pruneColumnWidths(widths, new Set(["a", "b"]))).toBe(widths);
    expect(pruneColumnWidths(widths, new Set(["b"]))).toEqual({ b: 500 });
  });
});
