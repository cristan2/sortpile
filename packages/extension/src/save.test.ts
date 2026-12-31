import type { PageOutcome } from "@sortpile/core";
import { expect, it } from "vitest";
import { markOf } from "./save.ts";

const added = { itemId: "i", change: "added" } as const;
const updated = { itemId: "i", change: "updated" } as const;
const mark = (outcome: PageOutcome) => markOf({ stored: true, outcome });

it("marks a page as saved when a Card or an Item was added", () => {
  expect(mark({ kind: "list", listId: "l", item: updated })).toBe("saved");
  expect(
    mark({ kind: "new-list", boardId: "b", title: "New", item: added }),
  ).toBe("saved");
  expect(mark({ kind: "my-pile", item: added })).toBe("saved");
  expect(mark({ kind: "repeated" })).toBe("saved");
});

it("marks a page as already there when neither was", () => {
  expect(
    mark({ kind: "already-placed", cardId: "c", listId: "l", item: added }),
  ).toBe("already-there");
  expect(mark({ kind: "my-pile", item: updated })).toBe("already-there");
});

it("marks a page as failed when it isn't stored", () => {
  expect(markOf(undefined)).toBe("failed");
  expect(markOf({ stored: false, reason: "not-stored" })).toBe("failed");
});
