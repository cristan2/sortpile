import { MY_PILE_ID, type EntryPointBoard } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  choiceOf,
  choiceOnBoard,
  offeredPicks,
  pileFor,
  pilesOf,
} from "./destination.ts";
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

describe("offeredPicks (§19.3.5)", () => {
  const lastPicked = { boardId: "home", listIds: { home: "home-2" } };
  const offered = (defaults: Defaults) =>
    offeredPicks({
      defaults,
      lastPicked,
      boardsCopy,
      showCard: true,
      shownFields: [],
    });

  it("is all of them when the defaults say nothing, or one that is lost", () => {
    expect(offered({ listIds: {} })).toEqual(lastPicked);
    expect(offered({ boardId: "locked", listIds: {} })).toEqual(lastPicked);
    expect(offered({ listIds: { home: "gone" } })).toEqual(lastPicked);
  });

  it("leaves out the Board or the List that a default gives", () => {
    expect(offered({ boardId: "home", listIds: {} })).toEqual({
      listIds: { home: "home-2" },
    });
    expect(offered({ listIds: { home: "home-1" } })).toEqual({
      boardId: "home",
      listIds: {},
    });
  });
});

describe("pileFor (§19.3.4)", () => {
  const MY_PILE = { id: MY_PILE_ID, name: "My pile" };
  const ARTICLES = { id: "articles", name: "Articles" };
  const GAMES = { id: "games", name: "Games" };
  const copy = {
    ...boardsCopy,
    piles: [MY_PILE, ARTICLES, GAMES],
    defaultPileId: "articles",
  };
  const own = board("own", { defaultPileId: "games" });

  it("is the Board's own default, or else the main one", () => {
    expect(pileFor(copy, own, undefined)).toBe(GAMES);
    expect(pileFor(copy, HOME, undefined)).toBe(ARTICLES);
    expect(pileFor(copy, undefined, undefined)).toBe(ARTICLES);
    const gone = board("gone", { defaultPileId: "gone" });
    expect(pileFor(copy, gone, undefined)).toBe(ARTICLES);
  });

  it("is the one picked, while it is there", () => {
    expect(pileFor(copy, own, MY_PILE_ID)).toBe(MY_PILE);
    expect(pileFor(copy, own, "gone")).toBe(GAMES);
  });

  it("is My pile with no names, or those of an older sortpile", () => {
    for (const older of [undefined, boardsCopy]) {
      expect(pilesOf(older)).toEqual([MY_PILE]);
      expect(pileFor(older, HOME, undefined)).toEqual(MY_PILE);
    }
  });
});
