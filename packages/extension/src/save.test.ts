import type { HandedPage, PageOutcome } from "@sortpile/core";
import { expect, it } from "vitest";
import { lostEdits, markOf } from "./save.ts";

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
  expect(markOf({ stored: false, reason: "invalid" })).toBe("failed");
});

it("knows when what the user typed went nowhere", () => {
  const page: HandedPage = {
    id: "a",
    targetUrl: "https://shop.example/lamp",
    pile: "my-pile",
  };
  const typed = { ...page, manualPreview: { title: "My lamp" } };
  const placed = { kind: "already-placed", cardId: "c", listId: "l" } as const;
  const lost = (page: HandedPage, outcome: PageOutcome) =>
    lostEdits(page, { stored: true, outcome });
  expect(lost(typed, placed)).toBe(true);
  expect(lost(page, placed)).toBe(false);
  expect(lost(typed, { ...placed, item: updated })).toBe(false);
  expect(lost(typed, { kind: "my-pile", item: added })).toBe(false);
});
