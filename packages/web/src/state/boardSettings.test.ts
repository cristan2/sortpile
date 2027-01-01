import {
  apply,
  emptyState,
  MY_PILE_ID,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { changeBoard, defaultPileMove, settingsOf } from "./boardSettings.ts";

/**
 * The Board "Reading", with Cards of a and b (My pile), c ("Articles") and x (a Source's), the Own piles "Articles"
 * and "Games", and d in My pile with no Card.
 */
function setup() {
  const ctx: Context = { newId: sequentialIds(), now: () => 1 };
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds as Id[];
  };
  const [boardId] = run({ kind: "createBoard", name: "Reading" }) as [Id];
  const [listId] = run({ kind: "addList", boardId, title: "Next" }) as [Id];
  const [articles] = run({ kind: "createPile", name: "Articles" }) as [Id];
  const [games] = run({ kind: "createPile", name: "Games" }) as [Id];
  const add = (text: string, pileId: Id, onBoard = true) =>
    run({
      kind: "addItemsFromLines",
      text,
      pileId,
      ...(onBoard && { listId }),
    })[0]!;
  const a = add("a", MY_PILE_ID);
  const b = add("b", MY_PILE_ID);
  const c = add("c", articles);
  const d = add("d", MY_PILE_ID, false);
  const [, x] = run({
    kind: "addSource",
    source: { kind: "fake", name: "Wishlist", config: {} },
    rows: [{ text: "x" }],
  }) as [Id, Id];
  run({ kind: "placeItem", itemId: x, listId, index: 0 });
  return {
    ...{ run, boardId, articles, games, a, b, c, d, x },
    get: () => state,
    board: () => state.boards[boardId]!,
  };
}

describe("defaultPileMove (§4.9)", () => {
  it("offers the Items on the Board that are in the Pile replaced", () => {
    const s = setup();
    expect(defaultPileMove(s.get(), s.board(), s.articles)).toEqual({
      from: MY_PILE_ID,
      to: s.articles,
      itemIds: [s.a, s.b],
    });
    s.run({
      kind: "setBoardDefaultPile",
      boardId: s.boardId,
      pileId: s.articles,
    });
    expect(defaultPileMove(s.get(), s.board(), s.games)).toMatchObject({
      from: s.articles,
      itemIds: [s.c],
    });
    expect(defaultPileMove(s.get(), s.board(), null)).toMatchObject({
      from: s.articles,
      to: MY_PILE_ID,
      itemIds: [s.c],
    });
  });

  it("offers those in the main default while the Board's own stays as it was", () => {
    const s = setup();
    s.run({
      kind: "setBoardDefaultPile",
      boardId: s.boardId,
      pileId: s.articles,
    });
    expect(defaultPileMove(s.get(), s.board(), s.articles)).toMatchObject({
      from: MY_PILE_ID,
      to: s.articles,
      itemIds: [s.a, s.b],
    });
  });

  it("offers nothing when the default is the same Pile, or none are in it", () => {
    const s = setup();
    expect(defaultPileMove(s.get(), s.board(), null)).toBeUndefined();
    expect(defaultPileMove(s.get(), s.board(), MY_PILE_ID)).toBeUndefined();
    s.run({ kind: "setDefaultPile", pileId: s.games });
    expect(defaultPileMove(s.get(), s.board(), s.articles)).toBeUndefined();
  });
});

describe("changeBoard (§7.1)", () => {
  it("is one operation for all that changed, and none for nothing", () => {
    const s = setup();
    const board = s.board();
    const before = settingsOf(board);
    expect(changeBoard(s.get(), board, before, before, undefined)).toBeNull();
    expect(
      changeBoard(s.get(), board, before, { ...before, name: "  " }, undefined),
    ).toBeNull();
    const move = defaultPileMove(s.get(), board, s.articles);
    s.run(
      changeBoard(
        s.get(),
        board,
        before,
        {
          name: " Books ",
          color: "teal",
          pileId: s.articles,
          hiddenPileIds: [s.games],
        },
        move,
      )!,
    );
    expect(s.board()).toMatchObject({
      name: "Books",
      color: "teal",
      defaultPileId: s.articles,
      hiddenPileIds: [s.games],
    });
    const pileOf = (id: Id) => s.get().items[id]!.ownPileId;
    expect([s.a, s.b, s.c, s.d, s.x].map(pileOf)).toEqual([
      s.articles,
      s.articles,
      s.articles,
      MY_PILE_ID,
      undefined,
    ]);
  });

  it("leaves what changed elsewhere meanwhile", () => {
    const s = setup();
    const before = settingsOf(s.board());
    s.run({ kind: "renameBoard", boardId: s.boardId, name: "Renamed" });
    const op = changeBoard(
      s.get(),
      s.board(),
      before,
      { ...before, color: "red" },
      undefined,
    );
    s.run(op!);
    expect(s.board()).toMatchObject({ name: "Renamed", color: "red" });
  });

  it("hides and shows only the Piles that were changed, over what the Board hides by then", () => {
    const s = setup();
    const hide = (...pileIds: Id[]) =>
      s.run({ kind: "setBoardHiddenPiles", boardId: s.boardId, pileIds });
    const change = (
      before: ReturnType<typeof settingsOf>,
      hiddenPileIds: readonly Id[],
    ) =>
      changeBoard(
        s.get(),
        s.board(),
        before,
        { ...before, hiddenPileIds },
        undefined,
      );
    hide(s.articles);
    const before = settingsOf(s.board());
    // Elsewhere, Games is hidden too, and a Pile is added, which shows. Here, Articles comes back and My pile goes.
    s.run({ kind: "createPile", name: "Films" });
    hide(s.articles, s.games);
    s.run(change(before, [MY_PILE_ID])!);
    expect(new Set(s.board().hiddenPileIds)).toEqual(
      new Set([MY_PILE_ID, s.games]),
    );
    // Done elsewhere already, it is no step to undo.
    expect(change(before, [MY_PILE_ID])).toBeNull();

    // One deleted meanwhile is left out: the operation would be refused.
    const later = settingsOf(s.board());
    s.run({ kind: "deletePile", pileId: s.articles, keepItems: true });
    expect(change(later, [...later.hiddenPileIds, s.articles])).toBeNull();
    s.run(change(later, [s.articles])!);
    expect(s.board().hiddenPileIds).toBeUndefined();
  });

  it("changes nothing for a Board that still names a deleted Pile, when no Pile was ticked", () => {
    const s = setup();
    const board = { ...s.board(), hiddenPileIds: [s.articles, "gone"] };
    const before = settingsOf(board);
    expect(changeBoard(s.get(), board, before, before, undefined)).toBeNull();
  });
});
