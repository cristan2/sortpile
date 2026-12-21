import { describe, expect, it } from "vitest";
import {
  parseCollapsedLists,
  pruneCollapsedLists,
  withCollapsed,
} from "./collapsedLists.ts";

describe("the collapsed Lists", () => {
  it("are read back as a set of ids, leaving out what isn't one", () => {
    expect(parseCollapsedLists(null)).toEqual(new Set());
    expect(parseCollapsedLists("not json")).toEqual(new Set());
    expect(parseCollapsedLists('{"a":true}')).toEqual(new Set());
    expect(parseCollapsedLists('["a", 3, "b"]')).toEqual(new Set(["a", "b"]));
  });

  it("lose the ids of Lists that are gone, and stay the same set when none is", () => {
    const collapsed = new Set(["a", "b"]);
    expect(pruneCollapsedLists(collapsed, () => true)).toBe(collapsed);
    expect(pruneCollapsedLists(collapsed, (id) => id === "b")).toEqual(
      new Set(["b"]),
    );
  });

  it("take a List in or out, as a new set only when it changes", () => {
    const collapsed = new Set(["a"]);
    expect(withCollapsed(collapsed, "a", true)).toBe(collapsed);
    expect(withCollapsed(collapsed, "b", true)).toEqual(new Set(["a", "b"]));
    expect(withCollapsed(collapsed, "a", false)).toEqual(new Set());
    expect(collapsed).toEqual(new Set(["a"]));
  });
});
