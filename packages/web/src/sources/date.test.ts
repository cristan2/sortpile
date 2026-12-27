import { describe, expect, it } from "vitest";
import { parseDate } from "./date.ts";

describe("parseDate", () => {
  it("parses dates as midnight UTC, and nothing else", () => {
    expect(parseDate("2024-04-02")).toBe(Date.UTC(2024, 3, 2));
    expect(parseDate("April 2")).toBeUndefined();
    expect(parseDate("2026-02-31")).toBeUndefined();
    expect(parseDate("2026-13-01")).toBeUndefined();
  });
});
