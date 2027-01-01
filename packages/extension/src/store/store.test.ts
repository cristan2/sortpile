import { MY_PILE_ID } from "@sortpile/core";
import { expect, it } from "vitest";
import { withPick } from "./store.ts";

const last = { boardId: "home", listIds: { home: "home-1", work: "work-1" } };

it("remembers the Board, and its List apart from the other Boards' (§19.3.5)", () => {
  expect(withPick(last, "work", { listId: "work-2" })).toEqual({
    boardId: "work",
    listIds: { home: "home-1", work: "work-2" },
  });
});

it("keeps every List when no Board is picked", () => {
  expect(withPick(last, MY_PILE_ID, undefined)).toEqual({
    ...last,
    boardId: MY_PILE_ID,
  });
});

it("forgets the List of a Board where a new one was made", () => {
  const destination = { boardId: "home", newListTitle: "Soon" };
  expect(withPick(last, "home", destination)).toEqual({
    boardId: "home",
    listIds: { work: "work-1" },
  });
});
