import { describe, expect, it } from "vitest";
import type { Item } from "../model/types.ts";
import { sortItems } from "./sort.ts";

const item = (id: string, text: string): Item => ({
  id,
  createdAt: 0,
  updatedAt: 0,
  text,
  metadataMode: "target",
  providerTags: [],
  userTags: [],
  origins: [],
  ownPileId: "my-pile",
});

const ids = (items: readonly Item[]) => items.map((i) => i.id);
const asc = { field: "title", direction: "asc" } as const;
const desc = { field: "title", direction: "desc" } as const;

describe("sortItems", () => {
  const items = [item("a", "doom 10"), item("b", "Doom 2"), item("c", "Alpha")];

  it("keeps the given order for null", () => {
    expect(sortItems(items, null)).toBe(items);
  });

  it("sorts by title ignoring case and with numbers by value", () => {
    expect(ids(sortItems(items, asc))).toEqual(["c", "b", "a"]);
    expect(ids(sortItems(items, desc))).toEqual(["a", "b", "c"]);
  });

  it("keeps equal titles in the given order, in both directions", () => {
    const ties = [item("x", "Same"), item("y", "SAME"), item("z", "same")];
    expect(ids(sortItems(ties, asc))).toEqual(["x", "y", "z"]);
    expect(ids(sortItems(ties, desc))).toEqual(["x", "y", "z"]);
  });

  it("doesn't change the given array", () => {
    const copy = [...items];
    sortItems(items, asc);
    expect(items).toEqual(copy);
  });
});
