import { MY_PILE_ID, type EntryPointBoard } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { choiceOf, choiceOnBoard } from "./destination.ts";
import type { Defaults } from "./store/store.ts";

const board = (id: string, fields: Partial<EntryPointBoard> = {}) => ({
  id,
  name: `Board ${id}`,
  locked: false,
  lists: [
    { id: `${id}-1`, title: "Wishlist" },
    { id: `${id}-2`, title: "Later" },
  ],
  ...fields,
});
const HOME = board("home");
const LOCKED = board("locked", { locked: true });
const boardsCopy = { boards: [HOME, LOCKED], userTags: [] };
const choose = (defaults: Partial<Defaults>, copy = boardsCopy) =>
  choiceOf({ defaults: { listIds: {}, ...defaults }, boardsCopy: copy });
const ASK_BOARD = { kind: "ask-board" };

describe("choiceOf", () => {
  it("asks nothing with a default Board and its default List", () => {
    expect(choose({ boardId: "home", listIds: { home: "home-2" } })).toEqual({
      kind: "chosen",
      destination: { listId: "home-2" },
    });
  });

  it("asks nothing when My pile is the default, also before sortpile was open", () => {
    const defaults = { boardId: MY_PILE_ID, listIds: {} };
    expect(choose(defaults)).toEqual({ kind: "chosen" });
    expect(choiceOf({ defaults })).toEqual({ kind: "chosen" });
  });

  it("asks for the List alone when the default Board has no default one", () => {
    expect(choose({ boardId: "home" })).toEqual({
      kind: "ask-list",
      board: HOME,
    });
  });

  it("asks for the Board alone with only default Lists", () => {
    const defaults = { listIds: { home: "home-1" } };
    expect(choose(defaults)).toEqual(ASK_BOARD);
    expect(choiceOnBoard({ defaults }, HOME)).toEqual({
      kind: "chosen",
      destination: { listId: "home-1" },
    });
  });

  it("asks for the Board when the default one is deleted, locked or not known yet", () => {
    expect(choose({ boardId: "gone", listIds: { gone: "x" } })).toEqual(
      ASK_BOARD,
    );
    expect(
      choose({ boardId: "locked", listIds: { locked: "locked-1" } }),
    ).toEqual(ASK_BOARD);
    expect(choiceOf({ defaults: { boardId: "home", listIds: {} } })).toEqual(
      ASK_BOARD,
    );
  });

  it("asks for the List when the default one is deleted, or now on another Board", () => {
    for (const listId of ["gone", "locked-1"])
      expect(
        choose({ boardId: "home", listIds: { home: listId } }),
      ).toMatchObject({ kind: "ask-list" });
  });

  it("follows a renamed Board and List", () => {
    const renamed = board("home", {
      name: "Office",
      lists: [{ id: "home-1", title: "Soon" }],
    });
    expect(
      choose(
        { boardId: "home", listIds: { home: "home-1" } },
        { boards: [renamed], userTags: [] },
      ),
    ).toEqual({ kind: "chosen", destination: { listId: "home-1" } });
  });
});
