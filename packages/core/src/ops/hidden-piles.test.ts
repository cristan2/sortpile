import { describe, expect, it } from "vitest";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState } from "../model/state.ts";
import { MY_PILE_ID, type Id } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { Operation } from "./operation.ts";

/** The Boards "To play" and "Films", and the Sources "Wishlist" and "Watchlist", with one Item in each Pile. */
function setup() {
  let time = 1;
  const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
  const history = new History(emptyState(), ctx);
  const step = (op: Operation): readonly Id[] => history.do(op).createdIds;
  const [play] = step({ kind: "createBoard", name: "To play" }) as [Id];
  const [films] = step({ kind: "createBoard", name: "Films" }) as [Id];
  const source = (name: string, text: string) =>
    step({
      kind: "addSource",
      source: { kind: "fake", name, config: {} },
      rows: [{ text }],
    }) as [Id, Id];
  const [wishlist] = source("Wishlist", "Hades");
  const [watchlist, alien] = source("Watchlist", "Alien");
  const hide = (boardId: Id, ...pileIds: Id[]) =>
    history.do({ kind: "setBoardHiddenPiles", boardId, pileIds });
  const hidden = (boardId: Id) => history.state.boards[boardId]!.hiddenPileIds;
  return {
    ...{ history, step, hide, hidden },
    ...{ play, films, wishlist, watchlist, alien },
  };
}

describe("setBoardHiddenPiles (§7.2)", () => {
  it("hides Piles on one Board, and shows them all again with none", () => {
    const { hide, hidden, history, play, films, watchlist } = setup();
    expect(hidden(play)).toBeUndefined();
    hide(play, watchlist, MY_PILE_ID, watchlist);
    expect(new Set(hidden(play))).toEqual(new Set([MY_PILE_ID, watchlist]));
    expect(hidden(play)).toHaveLength(2);
    expect(hidden(films)).toBeUndefined();
    hide(play);
    expect(history.state.boards[play]).not.toHaveProperty("hiddenPileIds");
  });

  it("is undone and redone, and the same choice in another order is no change", () => {
    const { hide, hidden, history, play, wishlist, watchlist } = setup();
    hide(play, watchlist, wishlist);
    const chosen = hidden(play);
    expect(hide(play, wishlist, watchlist).changed).toBe(false);
    history.undo();
    expect(hidden(play)).toBeUndefined();
    history.redo();
    expect(hidden(play)).toEqual(chosen);
  });

  it("refuses an unknown Board and an unknown Pile", () => {
    const { hide, play, wishlist } = setup();
    expect(() => hide("gone", wishlist)).toThrow(OperationError);
    expect(() => hide(play, "gone")).toThrow(OperationError);
  });

  it("works on a locked Board (§3.6)", () => {
    const { hide, hidden, step, play, watchlist } = setup();
    step({ kind: "setBoardLocked", boardId: play, locked: true });
    hide(play, watchlist);
    expect(hidden(play)).toEqual([watchlist]);
  });

  it("leaves the Cards of a hidden Pile's Items on the Board", () => {
    const { hide, step, history, play, watchlist, alien } = setup();
    const [listId] = step({
      kind: "addList",
      boardId: play,
      title: "Next",
    }) as [Id];
    step({ kind: "placeItem", itemId: alien, listId, index: 0 });
    hide(play, watchlist);
    expect(history.state.lists[listId]!.cardIds).toHaveLength(1);
  });
});

describe("deleting the Source of a hidden Pile (§4.5)", () => {
  it("takes it off every Board, a locked one too, and undo brings the choices back", () => {
    const { hide, hidden, step, history, play, films, wishlist, watchlist } =
      setup();
    hide(play, watchlist);
    hide(films, watchlist, wishlist);
    step({ kind: "setBoardLocked", boardId: films, locked: true });
    const before = history.state.boards;
    step({ kind: "deleteSource", sourceId: watchlist, keepCards: true });
    expect(history.state.boards[play]).not.toHaveProperty("hiddenPileIds");
    expect(hidden(films)).toEqual([wishlist]);
    history.undo();
    expect(history.state.boards).toEqual(before);
  });
});

describe("a Backup of hidden Piles (§11)", () => {
  it("keeps them", () => {
    const { hide, history, play, watchlist } = setup();
    hide(play, watchlist, MY_PILE_ID);
    expect(fromBackup(toBackup(history.state))).toEqual(history.state);
  });

  /** The Backup with the hidden Piles of "To play" replaced. */
  const restored = (hiddenPileIds: unknown) => {
    const { history, play, watchlist } = setup();
    const file = JSON.parse(toBackup(history.state));
    file.data.boards[play].hiddenPileIds =
      hiddenPileIds === "known and unknown"
        ? ["gone", watchlist, MY_PILE_ID]
        : hiddenPileIds;
    const board = fromBackup(JSON.stringify(file)).boards[play]!;
    return { board, watchlist };
  };

  it("drops ids that name no Pile", () => {
    const { board, watchlist } = restored("known and unknown");
    expect(new Set(board.hiddenPileIds)).toEqual(
      new Set([MY_PILE_ID, watchlist]),
    );
    expect(restored(["gone"]).board).not.toHaveProperty("hiddenPileIds");
  });

  it("refuses what isn't a list of ids", () => {
    expect(() => restored("my-pile")).toThrow();
    expect(() => restored([1])).toThrow();
  });
});
