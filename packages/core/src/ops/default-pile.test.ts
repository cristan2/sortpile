import { describe, expect, it } from "vitest";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { defaultPileId } from "../model/pile-order.ts";
import { emptyState } from "../model/state.ts";
import { MY_PILE_ID, type Id } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { Operation } from "./operation.ts";

/** The Boards "Reading" and "Play", each with a List, and the Own piles "Articles" and "Games". */
function setup() {
  let time = 1;
  const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
  const history = new History(emptyState(), ctx);
  const step = (op: Operation): Id => history.do(op).createdIds[0] as Id;
  const reading = step({ kind: "createBoard", name: "Reading" });
  const play = step({ kind: "createBoard", name: "Play" });
  const readingList = step({ kind: "addList", boardId: reading, title: "r" });
  const playList = step({ kind: "addList", boardId: play, title: "p" });
  const articles = step({ kind: "createPile", name: "Articles" });
  const games = step({ kind: "createPile", name: "Games" });
  const main = (pileId: Id) => step({ kind: "setDefaultPile", pileId });
  const own = (boardId: Id, pileId: Id | null) =>
    step({ kind: "setBoardDefaultPile", boardId, pileId });
  /** The Default Pile of a Board, or the main default. */
  const defaultOf = (boardId?: Id) =>
    defaultPileId(
      history.state,
      boardId === undefined ? undefined : history.state.boards[boardId],
    );
  /** The Own pile that took a line added on a List, or on none. */
  const pileOfNew = (listId?: Id) => {
    const item = step({
      kind: "addItemsFromLines",
      text: "x",
      ...(listId !== undefined && { listId }),
    });
    return history.state.items[item]!.ownPileId;
  };
  return {
    history,
    step,
    reading,
    play,
    readingList,
    playList,
    articles,
    games,
    main,
    own,
    defaultOf,
    pileOfNew,
  };
}

describe("the Default Pile (§4.9)", () => {
  it("is My pile until another is chosen, and can be it again", () => {
    const s = setup();
    expect(s.defaultOf()).toBe(MY_PILE_ID);
    expect(s.pileOfNew(s.readingList)).toBe(MY_PILE_ID);
    s.main(s.articles);
    expect(s.pileOfNew(s.readingList)).toBe(s.articles);
    expect(s.pileOfNew()).toBe(s.articles);
    s.main(MY_PILE_ID);
    expect(s.pileOfNew(s.readingList)).toBe(MY_PILE_ID);
  });

  it("is a Board's own before the main one, and the main one again once that is cleared", () => {
    const s = setup();
    s.main(s.articles);
    s.own(s.play, s.games);
    expect(s.pileOfNew(s.playList)).toBe(s.games);
    expect(s.pileOfNew(s.readingList)).toBe(s.articles);
    s.main(MY_PILE_ID);
    expect(s.pileOfNew(s.playList)).toBe(s.games);
    s.own(s.play, null);
    expect(s.pileOfNew(s.playList)).toBe(MY_PILE_ID);
    expect(s.history.state.boards[s.play]).not.toHaveProperty("defaultPileId");
  });

  it("can be pinned on a Board, My pile too, whatever the main one becomes", () => {
    const s = setup();
    s.own(s.play, MY_PILE_ID);
    s.main(s.articles);
    expect(s.pileOfNew(s.playList)).toBe(MY_PILE_ID);
  });

  it("gives way to the Pile an add names, and leaves the Items there are", () => {
    const s = setup();
    const item = s.step({ kind: "addItemsFromLines", text: "a" });
    s.main(s.articles);
    expect(s.history.state.items[item]!.ownPileId).toBe(MY_PILE_ID);
    const named = s.step({
      kind: "addItemsFromLines",
      text: "b",
      listId: s.readingList,
      pileId: s.games,
    });
    expect(s.history.state.items[named]!.ownPileId).toBe(s.games);
  });

  it("is undone, to missing where none was chosen; choosing the same changes nothing", () => {
    const s = setup();
    const { state } = s.history;
    s.main(MY_PILE_ID);
    s.own(s.play, null);
    expect(s.history.state).toEqual(state);
    expect(s.history.state.settings).not.toHaveProperty("defaultPileId");
    s.main(s.articles);
    s.own(s.play, s.games);
    const chosen = s.history.state;
    s.history.undo();
    s.history.undo();
    expect(s.history.state).toStrictEqual(state);
    s.history.redo();
    s.history.redo();
    expect(s.defaultOf()).toBe(s.articles);
    expect(s.defaultOf(s.play)).toBe(chosen.boards[s.play]!.defaultPileId);
  });

  it("is never a Source's Pile or an unknown one", () => {
    const s = setup();
    const source = s.step({
      kind: "addSource",
      source: { kind: "fake", name: "Wishlist", config: {} },
      rows: [],
    });
    for (const pileId of [source, "gone"]) {
      expect(() => s.main(pileId)).toThrow(OperationError);
      expect(() => s.own(s.play, pileId)).toThrow(OperationError);
    }
  });

  it("can be chosen for a locked Board", () => {
    const s = setup();
    s.step({ kind: "setBoardLocked", boardId: s.play, locked: true });
    s.own(s.play, s.games);
    expect(s.defaultOf(s.play)).toBe(s.games);
    s.step({ kind: "deletePile", pileId: s.games, keepItems: true });
    expect(s.defaultOf(s.play)).toBe(MY_PILE_ID);
  });

  it("gives its place up when its Pile is deleted, and undo gives it back", () => {
    const s = setup();
    s.main(s.articles);
    s.own(s.play, s.games);
    s.own(s.reading, s.articles);
    const before = s.history.state;
    s.step({ kind: "deletePile", pileId: s.games, keepItems: true });
    expect(s.defaultOf(s.play)).toBe(s.articles);
    s.step({ kind: "deletePile", pileId: s.articles, keepItems: true });
    for (const board of [undefined, s.play, s.reading])
      expect(s.defaultOf(board)).toBe(MY_PILE_ID);
    s.history.undo();
    s.history.undo();
    expect(s.history.state).toEqual(before);
  });

  it("is kept in a Backup, without what names no Own pile", () => {
    const s = setup();
    s.main(s.articles);
    s.own(s.play, s.games);
    const text = toBackup(s.history.state);
    expect(fromBackup(text)).toEqual(s.history.state);
    const file = JSON.parse(text);
    file.data.settings.defaultPileId = "gone";
    file.data.boards[s.play].defaultPileId = "gone";
    const restored = fromBackup(JSON.stringify(file));
    expect(restored.settings).not.toHaveProperty("defaultPileId");
    expect(restored.boards[s.play]).not.toHaveProperty("defaultPileId");
  });
});
