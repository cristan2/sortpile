import { describe, expect, it } from "vitest";
import { apply } from "../ops/apply.ts";
import { sequentialIds, type Context } from "./ids.ts";
import { itemsToPlace } from "./placement.ts";
import { emptyState } from "./state.ts";
import type { Id } from "./types.ts";

const ctx: Context = { newId: sequentialIds("pl"), now: () => 1 };

describe("itemsToPlace", () => {
  // "a" twice over (two Items, one Target URL), then "b" and "c".
  const { state, createdIds } = apply(
    emptyState(),
    {
      kind: "addItemsFromLines",
      text: "https://example.com/a\nhttps://example.com/a\nb\nc",
    },
    ctx,
  );
  const [a, copy, b, c] = createdIds as [Id, Id, Id, Id];
  const pick = (ids: Id[], placed: Id[] = []) =>
    itemsToPlace(state.items, new Set(placed), ids);

  it("keeps the order given", () => {
    expect(pick([c, a, b])).toEqual({ itemIds: [c, a, b], duplicates: 0 });
  });

  it("leaves out the Placed and the unknown, which aren't Duplicates left out", () => {
    expect(pick([a, "gone", b, c], [b])).toEqual({
      itemIds: [a, c],
      duplicates: 0,
    });
  });

  it("counts an Item given twice once, without calling it a Duplicate", () => {
    expect(pick([b, b])).toEqual({ itemIds: [b], duplicates: 0 });
  });

  it("keeps the first of Duplicates and counts each other one once", () => {
    expect(pick([copy, b, a, a])).toEqual({
      itemIds: [copy, b],
      duplicates: 1,
    });
  });
});
