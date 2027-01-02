import { describe, expect, it } from "vitest";
import { boardListIds } from "../model/columns.ts";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { metadataUrl } from "../model/item.ts";
import { boardItems, repeatedCards } from "../model/placement.ts";
import { emptyState, type State } from "../model/state.ts";
import type { Filter, Id, Item, Source } from "../model/types.ts";
import { apply } from "./apply.ts";
import { OperationError } from "./errors.ts";
import {
  MAX_NAME_LENGTH,
  removeItemsInNoPile,
  withoutOwnPile,
} from "./helpers.ts";
import type { Operation } from "./operation.ts";
import { Transaction } from "./transaction.ts";

function testContext(): Context {
  let clock = 1000;
  return { newId: sequentialIds("id"), now: () => ++clock };
}

/** One context for the whole file, so ids and timestamps never repeat. */
const ctx = testContext();

/** Checks the cross-references every State must keep. `repeated` allows several Cards of an Item on a Board. */
function expectConsistent(state: State, repeated = false): void {
  const { boards, lists, cards, items, sources, settings } = state;
  expect([...settings.boardOrder].sort()).toEqual(Object.keys(boards).sort());
  if (settings.activeBoardId !== null)
    expect(boards[settings.activeBoardId]).toBeDefined();
  const listsSeen: Id[] = [];
  const columnIds = new Set<Id>();
  for (const board of Object.values(boards)) {
    for (const column of board.columns) {
      expect(column.listIds.length).toBeGreaterThan(0);
      expect(columnIds.has(column.id)).toBe(false);
      columnIds.add(column.id);
    }
    for (const listId of boardListIds(board)) {
      expect(lists[listId]?.boardId).toBe(board.id);
      listsSeen.push(listId);
    }
    // Once per Board (§3.4).
    const itemIds = boardListIds(board).flatMap((listId) =>
      lists[listId]!.cardIds.map((cardId) => cards[cardId]!.itemId),
    );
    if (!repeated) expect(new Set(itemIds).size).toBe(itemIds.length);
  }
  expect(listsSeen.sort()).toEqual(Object.keys(lists).sort());
  const cardsSeen: Id[] = [];
  for (const list of Object.values(lists)) {
    for (const cardId of list.cardIds) {
      expect(cards[cardId]?.listId).toBe(list.id);
      cardsSeen.push(cardId);
    }
  }
  expect(cardsSeen.sort()).toEqual(Object.keys(cards).sort());
  for (const card of Object.values(cards))
    expect(items[card.itemId]).toBeDefined();
  for (const source of Object.values(sources))
    for (const itemId of source.itemIds) expect(items[itemId]).toBeDefined();
  for (const item of Object.values(items))
    expect(item.ownPileId !== undefined || item.origins.length > 0).toBe(true);
}

/**
 * Applies an operation and checks the result: consistent, the old state untouched, the inverse
 * restoring it exactly (also after a JSON round trip), and the inverse of the inverse redoing it.
 */
function run(state: State, op: Operation, repeated = false) {
  const before = structuredClone(state);
  const result = apply(state, op, ctx);
  expect(state).toEqual(before);
  expectConsistent(result.state, repeated);
  const inverse = JSON.parse(JSON.stringify(result.inverse)) as Operation;
  const undone = apply(result.state, inverse, ctx);
  expect(undone.state).toEqual(state);
  const redone = apply(undone.state, undone.inverse, ctx);
  expect(redone.state).toEqual(result.state);
  return result;
}

/** A State with one Board "B" (Lists "L1", "L2") and a second Board "Other" (List "L3"). */
function fixture() {
  let state = emptyState();
  const step = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const [board] = step({ kind: "createBoard", name: "B" }) as [Id];
  const [l1] = step({ kind: "addList", boardId: board, title: "L1" }) as [Id];
  const [l2] = step({ kind: "addList", boardId: board, title: "L2" }) as [Id];
  const [other] = step({ kind: "createBoard", name: "Other" }) as [Id];
  const [l3] = step({ kind: "addList", boardId: other, title: "L3" }) as [Id];
  return { state, board, l1, l2, other, l3, step, get: () => state };
}

const columnIds = (state: State, boardId: Id) =>
  state.boards[boardId]!.columns.map((column) => column.id);

const cardItems = (state: State, listId: Id) =>
  state.lists[listId]!.cardIds.map((id) => {
    const item = state.items[state.cards[id]!.itemId]!;
    return item.text ?? item.targetUrl;
  });

const expectError = (fn: () => unknown, code: OperationError["code"]) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(OperationError);
    expect((error as OperationError).code).toBe(code);
    return;
  }
  throw new Error(`Expected an OperationError "${code}".`);
};

describe("Boards", () => {
  it("createBoard appends to the board order and opens the first Board", () => {
    const first = run(emptyState(), { kind: "createBoard", name: "Games" });
    const [id] = first.createdIds as [Id];
    expect(first.state.boards[id]).toMatchObject({
      name: "Games",
      columns: [],
      compact: false,
      filter: null,
      sort: null,
    });
    expect(first.state.settings).toMatchObject({
      boardOrder: [id],
      activeBoardId: id,
    });
    const second = run(first.state, { kind: "createBoard", name: "Films" });
    expect(second.state.settings.boardOrder).toEqual([
      id,
      second.createdIds[0],
    ]);
    expect(second.state.settings.activeBoardId).toBe(id);
  });

  it("renameBoard changes the name and stamps updatedAt", () => {
    const f = fixture();
    const { state } = run(f.state, {
      kind: "renameBoard",
      boardId: f.board,
      name: "Renamed",
    });
    expect(state.boards[f.board]!.name).toBe("Renamed");
    expect(state.boards[f.board]!.updatedAt).toBeGreaterThan(
      f.state.boards[f.board]!.updatedAt,
    );
  });

  it("setBoardCompact sets the flag, and setting it again changes nothing", () => {
    const f = fixture();
    const on = run(f.state, {
      kind: "setBoardCompact",
      boardId: f.board,
      compact: true,
    });
    expect(on.state.boards[f.board]!.compact).toBe(true);
    expect(on.changed).toBe(true);
    const again = run(on.state, {
      kind: "setBoardCompact",
      boardId: f.board,
      compact: true,
    });
    expect(again.changed).toBe(false);
  });

  it("setBoardSimple and setBoardCompact turn each other off, never on", () => {
    const f = fixture();
    const view = (state: State) => {
      const { compact, simple } = state.boards[f.board]!;
      return { compact, simple };
    };
    const set = (
      state: State,
      kind: "setBoardCompact" | "setBoardSimple",
      on: boolean,
    ) =>
      run(
        state,
        kind === "setBoardCompact"
          ? { kind, boardId: f.board, compact: on }
          : { kind, boardId: f.board, simple: on },
      );
    const simple = set(
      set(f.state, "setBoardCompact", true).state,
      "setBoardSimple",
      true,
    );
    expect(view(simple.state)).toEqual({ compact: false, simple: true });
    expect(set(simple.state, "setBoardSimple", true).changed).toBe(false);
    expect(set(simple.state, "setBoardCompact", false).changed).toBe(false);

    const compact = set(simple.state, "setBoardCompact", true).state;
    expect(view(compact)).toEqual({ compact: true });
    expect(compact.boards[f.board]).not.toHaveProperty("simple");
    expect(set(compact, "setBoardSimple", false).changed).toBe(false);

    const normal = set(simple.state, "setBoardSimple", false).state;
    expect(view(normal)).toEqual({ compact: false });
  });

  it("setBoardFilter keeps the active fields in order, and the same or no filter changes nothing", () => {
    const f = fixture();
    const set = (state: State, filter: Filter) =>
      run(state, { kind: "setBoardFilter", boardId: f.board, filter });
    expect(set(f.state, {}).changed).toBe(false);
    const on = set(f.state, { hasDemo: "include", released: "exclude" });
    const { filter } = on.state.boards[f.board]!;
    expect(Object.entries(filter!)).toEqual([
      ["released", "exclude"],
      ["hasDemo", "include"],
    ]);
    expect(on.state.boards[f.other]!.filter).toBeNull();
    expect(
      set(on.state, { released: "exclude", hasDemo: "include" }).changed,
    ).toBe(false);
    expect(set(on.state, {}).state.boards[f.board]!.filter).toBeNull();
    expect(run(on.state, on.inverse).state).toEqual(f.state);
  });

  it("deleteBoard deletes its Lists and Cards in one operation and keeps the Items", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "a\nb", listId: f.l1 });
    f.step({ kind: "addItemsFromLines", text: "c", listId: f.l3 });
    const { state, inverse } = run(f.get(), {
      kind: "deleteBoard",
      boardId: f.board,
    });
    expect(Object.keys(state.boards)).toEqual([f.other]);
    expect(Object.keys(state.lists)).toEqual([f.l3]);
    expect(Object.keys(state.cards)).toHaveLength(1);
    expect(Object.values(state.items).map((i) => i.text)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(state.settings.activeBoardId).toBe(f.other);
    expect(inverse.kind).toBe("restore");
  });

  it("deleteBoard of the last Board leaves no active Board", () => {
    const first = apply(
      emptyState(),
      { kind: "createBoard", name: "Only" },
      ctx,
    );
    const { state } = run(first.state, {
      kind: "deleteBoard",
      boardId: first.createdIds[0]!,
    });
    expect(state.settings).toMatchObject({
      boardOrder: [],
      activeBoardId: null,
    });
  });

  it("deleteBoard of an inactive Board keeps the active one", () => {
    const f = fixture();
    const { state } = run(f.state, { kind: "deleteBoard", boardId: f.other });
    expect(state.settings.activeBoardId).toBe(f.board);
  });

  it("reorderBoards moves a Board, clamping the index", () => {
    const f = fixture();
    const [third] = f.step({ kind: "createBoard", name: "Third" }) as [Id];
    expect(
      run(f.get(), { kind: "reorderBoards", boardId: third, toIndex: 0 }).state
        .settings.boardOrder,
    ).toEqual([third, f.board, f.other]);
    expect(
      run(f.get(), { kind: "reorderBoards", boardId: f.board, toIndex: 99 })
        .state.settings.boardOrder,
    ).toEqual([f.other, third, f.board]);
    expect(
      run(f.get(), { kind: "reorderBoards", boardId: third, toIndex: -5 }).state
        .settings.boardOrder,
    ).toEqual([third, f.board, f.other]);
  });

  it("undo restores only the Settings fields the operation changed", () => {
    const f = fixture();
    const [third] = f.step({ kind: "createBoard", name: "Third" }) as [Id];
    const result = apply(
      f.get(),
      { kind: "reorderBoards", boardId: third, toIndex: 0 },
      ctx,
    );
    expect(result.inverse.patch.settings).toEqual({
      boardOrder: [f.board, f.other, third],
    });
    // Settings changed outside operations after it (theme, panel, active Board) survive its undo.
    const later: State = {
      ...result.state,
      settings: {
        ...result.state.settings,
        theme: "dark",
        pilesPanelOpen: false,
        openPileId: "my-pile",
        activeBoardId: third,
      },
    };
    const undone = apply(later, result.inverse, ctx).state;
    expect(undone.settings).toEqual({
      ...later.settings,
      boardOrder: [f.board, f.other, third],
    });
  });

  it(`rejects names over ${MAX_NAME_LENGTH} characters`, () => {
    const f = fixture();
    const long = "x".repeat(MAX_NAME_LENGTH + 1);
    expectError(
      () => apply(f.state, { kind: "createBoard", name: long }, ctx),
      "name-too-long",
    );
    expectError(
      () =>
        apply(
          f.state,
          { kind: "renameBoard", boardId: f.board, name: long },
          ctx,
        ),
      "name-too-long",
    );
    run(f.state, {
      kind: "renameBoard",
      boardId: f.board,
      name: "x".repeat(MAX_NAME_LENGTH),
    });
  });
});

describe("Lists", () => {
  it("addList appends a List to its Board, in a new Column", () => {
    const f = fixture();
    const before = f.state.boards[f.board]!.columns;
    const { state, createdIds } = run(f.state, {
      kind: "addList",
      boardId: f.board,
      title: "L4",
    });
    const [listId, columnId] = createdIds as [Id, Id];
    expect(createdIds).toHaveLength(2);
    expect(state.boards[f.board]!.columns).toEqual([
      ...before,
      { id: columnId, listIds: [listId] },
    ]);
    expect(boardListIds(state.boards[f.board]!)).toEqual([f.l1, f.l2, listId]);
    expect(state.lists[createdIds[0]!]).toMatchObject({
      boardId: f.board,
      title: "L4",
      cardIds: [],
    });
  });

  it("renameList changes the title", () => {
    const f = fixture();
    const { state } = run(f.state, {
      kind: "renameList",
      listId: f.l2,
      title: "Later",
    });
    expect(state.lists[f.l2]!.title).toBe("Later");
  });

  it("setListColor sets and clears the colour, and refuses another value (§7.7)", () => {
    const f = fixture();
    const { state } = run(f.state, {
      kind: "setListColor",
      listId: f.l1,
      color: "teal",
    });
    expect(state.lists[f.l1]!.color).toBe("teal");
    const cleared = run(state, {
      kind: "setListColor",
      listId: f.l1,
      color: null,
    });
    expect("color" in cleared.state.lists[f.l1]!).toBe(false);
    expectError(
      () =>
        apply(
          f.state,
          { kind: "setListColor", listId: f.l1, color: "wheat" as "teal" },
          ctx,
        ),
      "invalid",
    );
  });

  it("setBoardColor sets and clears the colour, and refuses another value (§7.7)", () => {
    const f = fixture();
    const op = { kind: "setBoardColor", boardId: f.board } as const;
    const { state } = run(f.state, { ...op, color: "teal" });
    expect(state.boards[f.board]!.color).toBe("teal");
    const cleared = run(state, { ...op, color: null });
    expect("color" in cleared.state.boards[f.board]!).toBe(false);
    expectError(
      () => apply(f.state, { ...op, color: "wheat" as "teal" }, ctx),
      "invalid",
    );
  });

  it("deleteList deletes its Cards and leaves its Items in My pile", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "a\nb", listId: f.l1 });
    const { state } = run(f.get(), {
      kind: "deleteList",
      listId: f.l1,
      keepItems: true,
    });
    expect(state.boards[f.board]!.columns).toEqual([
      f.state.boards[f.board]!.columns[1],
    ]);
    expect(state.lists[f.l1]).toBeUndefined();
    expect(Object.keys(state.cards)).toHaveLength(0);
    expect(
      Object.values(state.items).map((i) => [i.text, i.ownPileId]),
    ).toEqual([
      ["a", "my-pile"],
      ["b", "my-pile"],
    ]);
  });

  it("deleteList without keepItems deletes its Items from every Board and Pile", () => {
    const f = fixture();
    const [a] = f.step({
      kind: "addItemsFromLines",
      text: "a\nb",
      listId: f.l1,
    }) as [Id];
    f.step({ kind: "addItemsFromLines", text: "c", listId: f.l2 });
    f.step({ kind: "placeItem", itemId: a, listId: f.l3, index: 0 });
    const withSource = addSource(f.get(), [a]);
    const { state } = run(withSource, {
      kind: "deleteList",
      listId: f.l1,
      keepItems: false,
    });
    expect(state.lists[f.l1]).toBeUndefined();
    expect(Object.values(state.items).map((i) => i.text)).toEqual(["c"]);
    expect(cardItems(state, f.l2)).toEqual(["c"]);
    expect(state.lists[f.l3]!.cardIds).toEqual([]);
    expect(state.sources.s1!.itemIds).toEqual([]);
  });

  it("deleteList keeps its Column while other Lists are in it", () => {
    const f = fixture();
    const [c1] = columnIds(f.state, f.board);
    f.step({ kind: "moveList", listId: f.l2, toColumnId: c1!, toIndex: 1 });
    const { state } = run(f.get(), {
      kind: "deleteList",
      listId: f.l1,
      keepItems: true,
    });
    expect(state.boards[f.board]!.columns).toEqual([
      { id: c1, listIds: [f.l2] },
    ]);
  });

  it("moveColumn moves a Column, with its Lists, within its Board", () => {
    const f = fixture();
    const [c1, c2] = columnIds(f.state, f.board);
    const { state } = run(f.state, {
      kind: "moveColumn",
      columnId: c2!,
      toIndex: 0,
    });
    expect(state.boards[f.board]!.columns).toEqual([
      { id: c2, listIds: [f.l2] },
      { id: c1, listIds: [f.l1] },
    ]);
    // Clamped, and a Column moved to where it is changes nothing.
    expect(
      apply(state, { kind: "moveColumn", columnId: c1!, toIndex: 9 }, ctx)
        .changed,
    ).toBe(false);
  });

  it("moveList puts a List into another Column, removing the one it leaves empty", () => {
    const f = fixture();
    const l4 = f.step({ kind: "addList", boardId: f.board, title: "L4" })[0]!;
    const [c1, c2, c3] = columnIds(f.get(), f.board);
    const into = run(f.get(), {
      kind: "moveList",
      listId: f.l1,
      toColumnId: c3!,
      toIndex: 0,
    });
    expect(into.createdIds).toEqual([]);
    expect(into.state.boards[f.board]!.columns).toEqual([
      { id: c2, listIds: [f.l2] },
      { id: c3, listIds: [f.l1, l4] },
    ]);
    // Undo brings the removed Column back with its own id.
    const undone = apply(into.state, into.inverse, ctx).state;
    expect(columnIds(undone, f.board)).toEqual([c1, c2, c3]);

    // Within its own Column, and clamped.
    const within = run(into.state, {
      kind: "moveList",
      listId: f.l1,
      toColumnId: c3!,
      toIndex: 5,
    });
    expect(within.state.boards[f.board]!.columns[1]).toEqual({
      id: c3,
      listIds: [l4, f.l1],
    });
    // Where it already is: no change, so no undo step.
    expect(
      apply(
        within.state,
        { kind: "moveList", listId: f.l1, toColumnId: c3!, toIndex: 1 },
        ctx,
      ).changed,
    ).toBe(false);
  });

  it("moveList puts a List into a new Column at a Board index", () => {
    const f = fixture();
    const [c1, c2] = columnIds(f.state, f.board);
    const stacked = run(f.state, {
      kind: "moveList",
      listId: f.l2,
      toColumnId: c1!,
      toIndex: 0,
    }).state;
    const out = run(stacked, {
      kind: "moveList",
      listId: f.l1,
      newColumnAt: 0,
    });
    const [created] = out.createdIds as [Id];
    expect(out.createdIds).toHaveLength(1);
    expect(out.state.boards[f.board]!.columns).toEqual([
      { id: created, listIds: [f.l1] },
      { id: c1, listIds: [f.l2] },
    ]);
    // Undo and redo keep the same Column ids.
    const undone = apply(out.state, out.inverse, ctx);
    expect(undone.state).toEqual(stacked);
    expect(apply(undone.state, undone.inverse, ctx).state).toEqual(out.state);
    expect(c2).not.toBe(created);
  });

  it("moveList of a List alone in its Column moves that Column, keeping its id", () => {
    const f = fixture();
    const [c1, c2] = columnIds(f.state, f.board);
    const { state, createdIds } = run(f.state, {
      kind: "moveList",
      listId: f.l1,
      newColumnAt: 1,
    });
    expect(createdIds).toEqual([]);
    expect(columnIds(state, f.board)).toEqual([c2, c1]);
  });

  it("moveList of a List alone in its Column into that Column changes nothing", () => {
    const f = fixture();
    const [c1] = columnIds(f.state, f.board);
    const result = apply(
      f.state,
      { kind: "moveList", listId: f.l1, toColumnId: c1!, toIndex: 0 },
      ctx,
    );
    expect(result.changed).toBe(false);
    expect(result.state.boards[f.board]!.columns).toEqual(
      f.state.boards[f.board]!.columns,
    );
  });

  it("moveList refuses a Column of another Board, and unknown Columns", () => {
    const f = fixture();
    const [far] = columnIds(f.state, f.other);
    expectError(
      () =>
        apply(
          f.state,
          { kind: "moveList", listId: f.l1, toColumnId: far!, toIndex: 0 },
          ctx,
        ),
      "other-board",
    );
    expectError(
      () =>
        apply(
          f.state,
          { kind: "moveList", listId: f.l1, toColumnId: "x", toIndex: 0 },
          ctx,
        ),
      "unknown-id",
    );
  });

  it("moveListToBoard takes a List alone in its Column along with that Column, to the end", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "a\nb", listId: f.l1 });
    f.step({ kind: "setListColor", listId: f.l1, color: "red" });
    const before = f.get();
    const [c1, c2] = columnIds(before, f.board);
    const [c3] = columnIds(before, f.other);
    const { state, createdIds } = run(before, {
      kind: "moveListToBoard",
      listId: f.l1,
      toBoardId: f.other,
    });
    expect(createdIds).toEqual([]);
    expect(columnIds(state, f.board)).toEqual([c2]);
    expect(state.boards[f.other]!.columns).toEqual([
      { id: c3, listIds: [f.l3] },
      { id: c1, listIds: [f.l1] },
    ]);
    const { boardId, updatedAt, ...kept } = state.lists[f.l1]!;
    expect(boardId).toBe(f.other);
    expect(updatedAt).toBeGreaterThan(before.lists[f.l1]!.updatedAt);
    expect(before.lists[f.l1]).toMatchObject(kept);
    expect(state.cards).toBe(before.cards);
    expect(state.settings.activeBoardId).toBe(f.board);
  });

  it("moveListToBoard gives a stacked List a new Column, and can empty a Board", () => {
    const f = fixture();
    const [c1] = columnIds(f.state, f.board);
    f.step({ kind: "moveList", listId: f.l2, toColumnId: c1!, toIndex: 0 });
    const first = run(f.get(), {
      kind: "moveListToBoard",
      listId: f.l2,
      toBoardId: f.other,
    });
    expect(first.createdIds).toHaveLength(1);
    expect(first.state.boards[f.board]!.columns).toEqual([
      { id: c1, listIds: [f.l1] },
    ]);
    expect(first.state.boards[f.other]!.columns[1]).toEqual({
      id: first.createdIds[0],
      listIds: [f.l2],
    });
    const second = run(first.state, {
      kind: "moveListToBoard",
      listId: f.l1,
      toBoardId: f.other,
    });
    expect(second.state.boards[f.board]!.columns).toEqual([]);
  });

  it("moveListToBoard keeps both Cards of an Item that is on the target Board (§3.4)", () => {
    const f = fixture();
    const [itemId] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id];
    f.step({ kind: "placeItem", itemId, listId: f.l3, index: 0 });
    const { state } = run(
      f.get(),
      { kind: "moveListToBoard", listId: f.l1, toBoardId: f.other },
      true,
    );
    const board = state.boards[f.other]!;
    const both = [...state.lists[f.l3]!.cardIds, ...state.lists[f.l1]!.cardIds];
    expect(both).toHaveLength(2);
    expect(
      repeatedCards(state, board)
        .get(itemId)
        ?.map((card) => card.id),
    ).toEqual(both);
    expect(boardItems(state, board).map((item) => item.id)).toEqual([itemId]);
    expect(repeatedCards(state, state.boards[f.board]!).size).toBe(0);
    // A Backup of such a Board restores.
    expect(fromBackup(toBackup(state))).toEqual(state);
  });

  it("moveListToBoard refuses the List's own Board and unknown ids", () => {
    const f = fixture();
    const move = (listId: Id, toBoardId: Id) => () =>
      apply(f.state, { kind: "moveListToBoard", listId, toBoardId }, ctx);
    expectError(move(f.l1, f.board), "invalid");
    expectError(move("x", f.other), "unknown-id");
    expectError(move(f.l1, "x"), "unknown-id");
  });

  it("rejects List titles over the limit and unknown ids", () => {
    const f = fixture();
    expectError(
      () =>
        apply(
          f.state,
          { kind: "addList", boardId: f.board, title: "x".repeat(201) },
          ctx,
        ),
      "name-too-long",
    );
    expectError(
      () =>
        apply(f.state, { kind: "addList", boardId: "nope", title: "x" }, ctx),
      "unknown-id",
    );
    expectError(
      () =>
        apply(
          f.state,
          { kind: "deleteList", listId: "nope", keepItems: true },
          ctx,
        ),
      "unknown-id",
    );
  });
});

describe("addItemsFromLines", () => {
  it("gives IMDb and Letterboxd film links the catalog mode, also when an edit makes one", () => {
    const f = fixture();
    const [film, short, other] = f.step({
      kind: "addItemsFromLines",
      text: "https://www.imdb.com/title/tt0113277/\nhttps://boxd.it/2bg8\nhttps://example.com/a",
    });
    const mode = (id: string | undefined) =>
      f.get().items[id as string]?.metadataMode;
    expect([film, short, other].map(mode).sort()).toEqual([
      "catalog",
      "catalog",
      "target",
    ]);
    const plain = [film, short, other].find((id) => mode(id) === "target");
    f.step({
      kind: "editItem",
      itemId: plain as string,
      targetUrl: "https://letterboxd.com/film/heat-1995/",
    });
    expect(mode(plain)).toBe("catalog");
    // Without a Type its film would never be looked up.
    expect(f.get().items[plain as string]?.type).toBe("film");
  });

  it("keeps the Type an Item has when an edit makes it a film link", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://store.steampowered.com/app/620/",
    }) as [Id];
    f.step({
      kind: "editItem",
      itemId: item,
      targetUrl: "https://letterboxd.com/film/heat-1995/",
    });
    expect(f.get().items[item]?.type).toBe("game");
  });

  it("assigns one operation's ids ascending in line order, as plain strings", () => {
    const ids = ["b", "c", "B", "a"];
    const { state } = apply(
      emptyState(),
      { kind: "addItemsFromLines", text: "1\n2\n3\n4" },
      { newId: () => ids.shift()!, now: () => 1 },
    );
    const byLine = Object.values(state.items).sort((x, y) =>
      x.text!.localeCompare(y.text!),
    );
    expect(byLine.map((item) => item.id)).toEqual(["B", "a", "b", "c"]);
  });

  it("adds Items to My pile only, from the My pile box", () => {
    const f = fixture();
    const { state, createdIds } = run(f.state, {
      kind: "addItemsFromLines",
      text: " Hades \n\nhttps://store.steampowered.com/app/1145360/\n",
    });
    expect(createdIds).toHaveLength(2);
    const [a, b] = createdIds.map((id) => state.items[id]!);
    expect(a).toMatchObject({
      text: "Hades",
      ownPileId: "my-pile",
      metadataMode: "target",
      origins: [],
      providerTags: [],
      userTags: [],
    });
    expect(a!.targetUrl).toBeUndefined();
    expect(b).toMatchObject({
      targetUrl: "https://store.steampowered.com/app/1145360/",
    });
    expect(Object.keys(state.cards)).toHaveLength(0);
  });

  it("gives each URL the Type its domain implies, and none to other URLs and text", () => {
    const lines = [
      ["https://store.steampowered.com/app/1145360/", "game"],
      ["https://www.gog.com/en/game/hades", "game"],
      ["https://letterboxd.com/film/heat-1995/", "film"],
      ["https://www.imdb.com/title/tt0113277/", "film"],
      ["https://example.com/page", undefined],
      ["just text", undefined],
    ] as const;
    const { state, createdIds } = run(fixture().state, {
      kind: "addItemsFromLines",
      text: lines.map(([line]) => line).join("\n"),
    });
    const types = Object.fromEntries(
      createdIds.map((id) => {
        const item = state.items[id]!;
        return [item.targetUrl ?? item.text, item.type];
      }),
    );
    for (const [line, type] of lines) expect(types[line]).toBe(type);
  });

  it("adds Items with Cards at an index of a List, in one operation", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "x\ny", listId: f.l1 });
    const { state, createdIds } = run(f.get(), {
      kind: "addItemsFromLines",
      text: "a\nb",
      listId: f.l1,
      index: 1,
    });
    expect(createdIds).toHaveLength(4);
    expect(cardItems(state, f.l1)).toEqual(["x", "a", "b", "y"]);
  });

  it("appends at the end without an index, and clamps an index out of range", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "x", listId: f.l1 });
    expect(
      cardItems(
        run(f.get(), { kind: "addItemsFromLines", text: "a", listId: f.l1 })
          .state,
        f.l1,
      ),
    ).toEqual(["x", "a"]);
    expect(
      cardItems(
        run(f.get(), {
          kind: "addItemsFromLines",
          text: "a",
          listId: f.l1,
          index: -3,
        }).state,
        f.l1,
      ),
    ).toEqual(["a", "x"]);
  });

  it("gives no Card to a line whose Item is Placed on the Board through a Duplicate (§7.4)", () => {
    const f = fixture();
    const url = "https://store.steampowered.com/app/10/";
    f.step({ kind: "addItemsFromLines", text: url, listId: f.l2 });
    f.step({ kind: "addItemsFromLines", text: url, listId: f.l3 });
    const { state, createdIds } = run(f.get(), {
      kind: "addItemsFromLines",
      text: `a\n${url}\nb`,
      listId: f.l1,
    });
    // Three Items, all in My pile, and Cards for the two lines that weren't Placed.
    expect(createdIds).toHaveLength(5);
    expect(
      createdIds
        .slice(0, 3)
        .every((id) => state.items[id]!.ownPileId === "my-pile"),
    ).toBe(true);
    expect(cardItems(state, f.l1)).toEqual(["a", "b"]);
    expect(cardItems(state, f.l2)).toEqual([url]);
  });

  it("gives one Card to lines of one paste that are Duplicates of each other", () => {
    const f = fixture();
    const url = "https://store.steampowered.com/app/10/";
    const { state } = run(f.state, {
      kind: "addItemsFromLines",
      text: `${url}\n${url.replace("https", "http")}\nx\nx`,
      listId: f.l1,
    });
    expect(Object.keys(state.items)).toHaveLength(4);
    // Plain-text Items have no Duplicates (§5.6.1).
    expect(cardItems(state, f.l1)).toEqual([url, "x", "x"]);
  });

  it("changes no List when every line is Placed already", () => {
    const f = fixture();
    const url = "https://store.steampowered.com/app/10/";
    f.step({ kind: "addItemsFromLines", text: url, listId: f.l2 });
    const before = f.get();
    const { state, createdIds } = run(before, {
      kind: "addItemsFromLines",
      text: url,
      listId: f.l1,
    });
    expect(createdIds).toHaveLength(1);
    expect(state.lists).toBe(before.lists);
  });

  it("changes nothing for blank text", () => {
    const f = fixture();
    const { state, createdIds } = run(f.state, {
      kind: "addItemsFromLines",
      text: "\n  \n",
      listId: f.l1,
    });
    expect(createdIds).toEqual([]);
    expect(state).toEqual(f.state);
  });
});

describe("Cards", () => {
  it("placeItem creates a Card when the Item is not on the Board", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "a" }) as [Id];
    const { state, createdIds } = run(f.get(), {
      kind: "placeItem",
      itemId: item,
      listId: f.l2,
      index: 0,
    });
    expect(createdIds).toHaveLength(1);
    expect(state.cards[createdIds[0]!]).toMatchObject({
      listId: f.l2,
      itemId: item,
    });
    expect(state.lists[f.l2]!.cardIds).toEqual(createdIds);
  });

  it("placeItem moves the existing Card when the Item is on the Board already (once per Board)", () => {
    const f = fixture();
    const [item, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    f.step({ kind: "addItemsFromLines", text: "b", listId: f.l2 });
    const { state, createdIds } = run(f.get(), {
      kind: "placeItem",
      itemId: item,
      listId: f.l2,
      index: 1,
    });
    expect(createdIds).toEqual([]);
    expect(state.lists[f.l1]!.cardIds).toEqual([]);
    expect(cardItems(state, f.l2)).toEqual(["b", "a"]);
    expect(state.cards[card]!.listId).toBe(f.l2);
  });

  it("placeItem puts the same Item on another Board as a second Card", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id];
    const { state, createdIds } = run(f.get(), {
      kind: "placeItem",
      itemId: item,
      listId: f.l3,
      index: 0,
    });
    expect(createdIds).toHaveLength(1);
    expect(Object.keys(state.cards)).toHaveLength(2);
  });

  it("moveCard moves within a List and to another List of the same Board", () => {
    const f = fixture();
    const ids = f.step({
      kind: "addItemsFromLines",
      text: "a\nb\nc",
      listId: f.l1,
    });
    const cardA = ids[3]!;
    const within = run(f.get(), {
      kind: "moveCard",
      cardId: cardA,
      toListId: f.l1,
      toIndex: 2,
    });
    expect(cardItems(within.state, f.l1)).toEqual(["b", "c", "a"]);
    const across = run(f.get(), {
      kind: "moveCard",
      cardId: cardA,
      toListId: f.l2,
      toIndex: 5,
    });
    expect(cardItems(across.state, f.l1)).toEqual(["b", "c"]);
    expect(cardItems(across.state, f.l2)).toEqual(["a"]);
    expect(across.state.cards[cardA]!.listId).toBe(f.l2);
  });

  it("moveCard refuses a List of another Board", () => {
    const f = fixture();
    const ids = f.step({ kind: "addItemsFromLines", text: "a", listId: f.l1 });
    expectError(
      () =>
        apply(
          f.get(),
          { kind: "moveCard", cardId: ids[1]!, toListId: f.l3, toIndex: 0 },
          ctx,
        ),
      "other-board",
    );
  });

  it("deleteCard removes the Card and keeps the Item in its Pile", () => {
    const f = fixture();
    const [item, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    const { state } = run(f.get(), { kind: "deleteCard", cardId: card });
    expect(state.cards[card]).toBeUndefined();
    expect(state.lists[f.l1]!.cardIds).toEqual([]);
    expect(state.items[item]!.ownPileId).toBe("my-pile");
  });

  it("editCard sets, keeps and clears the title override and note", () => {
    const f = fixture();
    const [, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    const set = run(f.get(), {
      kind: "editCard",
      cardId: card,
      titleOverride: "A!",
      note: "buy on sale",
    });
    expect(set.state.cards[card]).toMatchObject({
      titleOverride: "A!",
      note: "buy on sale",
    });
    const cleared = run(set.state, {
      kind: "editCard",
      cardId: card,
      titleOverride: null,
    });
    expect(cleared.state.cards[card]!.note).toBe("buy on sale");
    expect("titleOverride" in cleared.state.cards[card]!).toBe(false);
  });

  it("editCard sets, keeps and clears the Card colour, and refuses an unknown one", () => {
    const f = fixture();
    const [, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    const preset = run(f.get(), {
      kind: "editCard",
      cardId: card,
      color: "teal",
    });
    expect(preset.state.cards[card]!.color).toBe("teal");
    const custom = run(preset.state, {
      kind: "editCard",
      cardId: card,
      color: "#1a2b3c",
    });
    expect(custom.state.cards[card]!.color).toBe("#1a2b3c");
    const kept = run(custom.state, {
      kind: "editCard",
      cardId: card,
      note: "n",
    });
    expect(kept.state.cards[card]!.color).toBe("#1a2b3c");
    const cleared = run(kept.state, {
      kind: "editCard",
      cardId: card,
      color: null,
    });
    expect("color" in cleared.state.cards[card]!).toBe(false);
    for (const color of ["wheat", "#ABCDEF", "#abc"])
      expectError(
        () =>
          apply(
            f.get(),
            {
              kind: "editCard",
              cardId: card,
              color: color as "gray",
            },
            ctx,
          ),
        "invalid",
      );
  });
});

describe("editCard: Checked (§7.8)", () => {
  it("checks and unchecks a Card, keeps it through another edit, and undoes", () => {
    const f = fixture();
    const [, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    const checked = run(f.get(), {
      kind: "editCard",
      cardId: card,
      checked: true,
    });
    expect(checked.state.cards[card]!.checked).toBe(true);
    const kept = run(checked.state, {
      kind: "editCard",
      cardId: card,
      note: "n",
    });
    expect(kept.state.cards[card]!.checked).toBe(true);
    const unchecked = run(kept.state, {
      kind: "editCard",
      cardId: card,
      checked: false,
    });
    expect("checked" in unchecked.state.cards[card]!).toBe(false);
    const undone = run(checked.state, checked.inverse);
    expect("checked" in undone.state.cards[card]!).toBe(false);
  });
});

describe("moveCards", () => {
  it("moves several Cards as one operation, each to its index in the resulting order", () => {
    const f = fixture();
    f.step({ kind: "addItemsFromLines", text: "a\nb\nc", listId: f.l1 });
    f.step({ kind: "addItemsFromLines", text: "x\ny", listId: f.l2 });
    const cardOf = (text: string) =>
      Object.values(f.get().cards).find(
        (card) => f.get().items[card.itemId]!.text === text,
      )!.id;
    const { state } = run(f.get(), {
      kind: "moveCards",
      moves: [
        { cardId: cardOf("y"), toListId: f.l1, toIndex: 3 },
        { cardId: cardOf("a"), toListId: f.l1, toIndex: 1 },
        { cardId: cardOf("x"), toListId: f.l1, toIndex: 0 },
      ],
    });
    expect(cardItems(state, f.l1)).toEqual(["x", "a", "b", "y", "c"]);
    expect(cardItems(state, f.l2)).toEqual([]);
  });

  it("refuses a move to another Board and a Card moved twice", () => {
    const f = fixture();
    const [, card] = f.step({
      kind: "addItemsFromLines",
      text: "a",
      listId: f.l1,
    }) as [Id, Id];
    expectError(
      () =>
        apply(
          f.get(),
          {
            kind: "moveCards",
            moves: [{ cardId: card, toListId: f.l3, toIndex: 0 }],
          },
          ctx,
        ),
      "other-board",
    );
    expectError(
      () =>
        apply(
          f.get(),
          {
            kind: "moveCards",
            moves: [
              { cardId: card, toListId: f.l2, toIndex: 0 },
              { cardId: card, toListId: f.l1, toIndex: 0 },
            ],
          },
          ctx,
        ),
      "invalid",
    );
  });
});

describe("placeItems (§3.3)", () => {
  /**
   * Adds "a" to "e" to My pile, then gives "a" and "b" one catalog entry. "b" and "c" share a Target URL, so
   * "a" and "c" are Duplicates only through "b".
   */
  function piled() {
    const f = fixture();
    const ids = f.step({
      kind: "addItemsFromLines",
      text: [
        "https://example.com/a",
        "https://example.com/b",
        "https://example.com/b",
        "d",
        "e",
      ].join("\n"),
    });
    const catalogEntry = {
      catalog: "igdb",
      id: "1",
      url: "https://www.igdb.com/games/a",
    } as const;
    const base = f.get();
    const items = { ...base.items };
    for (const id of ids.slice(0, 2))
      items[id] = { ...items[id]!, catalogEntry };
    const [a, b, c, d, e] = ids as [Id, Id, Id, Id, Id];
    return { ...f, state: { ...base, items }, a, b, c, d, e };
  }

  const itemsOn = (state: State, listId: Id) =>
    state.lists[listId]!.cardIds.map((id) => state.cards[id]!.itemId);

  it("puts a Card for each at the end of the List, in the order given, as one step", () => {
    const f = piled();
    const first = apply(
      f.state,
      { kind: "placeItems", itemIds: [f.d], listId: f.l1 },
      ctx,
    ).state;
    const result = run(first, {
      kind: "placeItems",
      itemIds: [f.e, f.a],
      listId: f.l1,
    });
    expect(itemsOn(result.state, f.l1)).toEqual([f.d, f.e, f.a]);
    expect(result.createdIds).toEqual(
      result.state.lists[f.l1]!.cardIds.slice(1),
    );
  });

  it("skips an Item Placed on the Board, and never moves its Card", () => {
    const f = piled();
    const first = apply(
      f.state,
      { kind: "placeItems", itemIds: [f.d], listId: f.l2 },
      ctx,
    ).state;
    const next = run(first, {
      kind: "placeItems",
      itemIds: [f.d, f.e],
      listId: f.l1,
    }).state;
    expect(itemsOn(next, f.l1)).toEqual([f.e]);
    expect(next.lists[f.l2]).toBe(first.lists[f.l2]);
  });

  it("skips a Duplicate of a Placed Item, through a third one too", () => {
    const f = piled();
    const first = apply(
      f.state,
      { kind: "placeItems", itemIds: [f.a], listId: f.l2 },
      ctx,
    ).state;
    const result = apply(
      first,
      { kind: "placeItems", itemIds: [f.c, f.b], listId: f.l1 },
      ctx,
    );
    expect(result.changed).toBe(false);
  });

  it("adds one Card for an Item given twice, and for Duplicates, through a third one too", () => {
    const f = piled();
    const next = run(f.state, {
      kind: "placeItems",
      itemIds: [f.c, f.a, f.b, f.c, f.d, f.d],
      listId: f.l1,
    }).state;
    expect(itemsOn(next, f.l1)).toEqual([f.c, f.d]);
  });

  it("adds an Item that is Placed on another Board only", () => {
    const f = piled();
    const first = apply(
      f.state,
      { kind: "placeItems", itemIds: [f.d], listId: f.l3 },
      ctx,
    ).state;
    const next = run(first, {
      kind: "placeItems",
      itemIds: [f.d],
      listId: f.l1,
    }).state;
    expect(itemsOn(next, f.l1)).toEqual([f.d]);
  });

  it("placeItemsInNewList makes the List in a Column of its own, undone with its Cards", () => {
    const f = piled();
    const result = run(f.state, {
      kind: "placeItemsInNewList",
      itemIds: [f.e, f.d],
      boardId: f.board,
      title: "New",
    });
    const [listId, columnId, ...cardIds] = result.createdIds as Id[];
    expect(result.state.boards[f.board]!.columns.at(-1)).toEqual({
      id: columnId,
      listIds: [listId],
    });
    expect(result.state.lists[listId!]).toMatchObject({
      title: "New",
      cardIds,
    });
    expect(itemsOn(result.state, listId!)).toEqual([f.e, f.d]);
  });

  it("refuses an unknown Item or List", () => {
    const f = piled();
    expectError(
      () =>
        apply(
          f.state,
          { kind: "placeItems", itemIds: [f.d, "no"], listId: f.l1 },
          ctx,
        ),
      "unknown-id",
    );
    expectError(
      () =>
        apply(
          f.state,
          { kind: "placeItems", itemIds: [f.d], listId: "no" },
          ctx,
        ),
      "unknown-id",
    );
  });
});

describe("Items", () => {
  it("editItem changes the text or the Target URL", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "Hades" }) as [Id];
    const renamed = run(f.get(), {
      kind: "editItem",
      itemId: item,
      text: "Hades II",
    });
    expect(renamed.state.items[item]!.text).toBe("Hades II");
    const url = run(renamed.state, {
      kind: "editItem",
      itemId: item,
      targetUrl: "https://example.com/hades",
    });
    expect(url.state.items[item]!.targetUrl).toBe("https://example.com/hades");
    expect("text" in url.state.items[item]!).toBe(false);
  });

  it("editItem gives a Plain-text Item the Type its new Target URL implies, unless it has one", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "Portal 2" }) as [
      Id,
    ];
    const linked = (state: State, targetUrl: string) =>
      run(state, { kind: "editItem", itemId: item, targetUrl }).state.items[
        item
      ]!;
    const steam = "https://store.steampowered.com/app/620/";
    expect(linked(f.get(), steam).type).toBe("game");
    expect(linked(f.get(), "https://boxd.it/2bg8")).toMatchObject({
      type: "film",
      metadataMode: "catalog",
    });
    expect("type" in linked(f.get(), "https://example.com/x")).toBe(false);
    const typed = run(f.get(), {
      kind: "editItem",
      itemId: item,
      type: "other",
    }).state;
    expect(linked(typed, steam).type).toBe("other");
  });

  it("editItem drops what was read from the old content", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://store.steampowered.com/app/1/",
    }) as [Id];
    const read: State = {
      ...f.get(),
      items: {
        ...f.get().items,
        [item]: {
          ...f.get().items[item]!,
          metadataMode: "custom",
          customMetadataUrl: "https://www.igdb.com/games/x",
          preview: { title: "X", site: "Steam", fetchedAt: 1 },
          manualPreview: { title: "Mine" },
          catalogEntry: { catalog: "igdb", id: "7", url: "https://igdb/x" },
          userTags: ["coop"],
        },
      },
    };
    const moved = run(read, {
      kind: "editItem",
      itemId: item,
      targetUrl: "https://store.steampowered.com/app/2/",
    }).state.items[item]!;
    expect(moved).toMatchObject({
      metadataMode: "custom",
      customMetadataUrl: "https://www.igdb.com/games/x",
      manualPreview: { title: "Mine" },
      userTags: ["coop"],
    });
    expect(moved.preview).toBeUndefined();
    expect(moved.catalogEntry).toBeUndefined();
    const text = run(read, { kind: "editItem", itemId: item, text: "X" }).state
      .items[item]!;
    expect(text.metadataMode).toBe("target");
    expect(text.customMetadataUrl).toBeUndefined();
    expect(metadataUrl(text)).toBeUndefined();
    expect(text.manualPreview).toEqual({ title: "Mine" });
  });

  it("editItem replaces the Item's own User tags, each once, and Undo restores them", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://example.com/page",
    }) as [Id];
    const result = run(f.get(), {
      kind: "editItem",
      itemId: item,
      userTags: ["Co-op ", "co-op", "", "couch"],
    });
    expect(result.state.items[item]!.userTags).toEqual(["Co-op", "couch"]);
    expect(
      run(result.state, { kind: "editItem", itemId: item, userTags: [] }).state
        .items[item]!.userTags,
    ).toEqual([]);
  });

  it("editItem sets a custom Metadata URL and a manual preview, each in one operation", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://example.com/page",
    }) as [Id];
    const withPreview: State = {
      ...f.get(),
      items: {
        ...f.get().items,
        [item]: {
          ...f.get().items[item]!,
          preview: { title: "Old", site: "example.com", fetchedAt: 1 },
        },
      },
    };
    const custom = run(withPreview, {
      kind: "editItem",
      itemId: item,
      customMetadataUrl: "https://other.example/page",
      metadataMode: "custom",
      manualPreview: { title: "Mine", imageUrl: "https://img.example/a.png" },
    }).state.items[item]!;
    expect(custom).toMatchObject({
      targetUrl: "https://example.com/page",
      metadataMode: "custom",
      customMetadataUrl: "https://other.example/page",
      manualPreview: { title: "Mine", imageUrl: "https://img.example/a.png" },
    });
    expect(custom.preview).toBeUndefined();
    expect(metadataUrl(custom)).toBe("https://other.example/page");
    // A new URL in the custom mode drops the preview that belonged to the old one.
    const again = run(
      {
        ...withPreview,
        items: {
          ...withPreview.items,
          [item]: {
            ...custom,
            preview: withPreview.items[item]!.preview,
          } as Item,
        },
      },
      {
        kind: "editItem",
        itemId: item,
        customMetadataUrl: "https://third.example/",
      },
    ).state.items[item]!;
    expect(again.preview).toBeUndefined();
    const cleared = run(withPreview, {
      kind: "editItem",
      itemId: item,
      manualPreview: null,
    }).state.items[item]!;
    expect(cleared.manualPreview).toBeUndefined();
    expect(() =>
      run(withPreview, {
        kind: "editItem",
        itemId: item,
        customMetadataUrl: "ftp://x",
      }),
    ).toThrow(/http/);
  });

  it("editItem sets and clears the Type", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://example.com/arrival",
    }) as [Id];
    const film = run(f.get(), { kind: "editItem", itemId: item, type: "film" });
    expect(film.state.items[item]!.type).toBe("film");
    const cleared = run(film.state, {
      kind: "editItem",
      itemId: item,
      type: null,
    });
    expect("type" in cleared.state.items[item]!).toBe(false);
    expect(
      apply(cleared.state, { kind: "editItem", itemId: item, type: null }, ctx)
        .changed,
    ).toBe(false);
  });

  it("editItem changes the metadata mode, and a new Metadata URL drops the old preview", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://boxd.it/arrival",
    }) as [Id];
    const tmdb = "https://www.themoviedb.org/movie/329865";
    const withEntry: State = {
      ...f.get(),
      items: {
        ...f.get().items,
        [item]: {
          ...f.get().items[item]!,
          metadataMode: "target",
          preview: {
            title: "Arrival (2016)",
            site: "Letterboxd",
            fetchedAt: 1,
          },
          catalogEntry: { catalog: "tmdb", id: "329865", url: tmdb },
        },
      },
    };
    const catalog = run(withEntry, {
      kind: "editItem",
      itemId: item,
      metadataMode: "catalog",
    }).state.items[item]!;
    expect(catalog.metadataMode).toBe("catalog");
    expect(metadataUrl(catalog)).toBe(tmdb);
    expect(catalog.preview).toBeUndefined();

    const tmdbPreview = { title: "Arrival", site: "TMDB", fetchedAt: 2 };
    const fetched: State = {
      ...withEntry,
      items: {
        ...withEntry.items,
        [item]: { ...catalog, preview: tmdbPreview },
      },
    };
    const target = run(fetched, {
      kind: "editItem",
      itemId: item,
      metadataMode: "target",
    });
    expect(target.state.items[item]!.metadataMode).toBe("target");
    expect(target.state.items[item]!.preview).toBeUndefined();
    // Undo puts the preview of the old Metadata URL back.
    expect(
      apply(target.state, target.inverse, ctx).state.items[item]!.preview,
    ).toEqual(tmdbPreview);
  });

  it("editItem keeps the preview when the mode doesn't move the Metadata URL", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "https://example.com/x",
    }) as [Id];
    const preview = { title: "X", site: "example.com", fetchedAt: 1 };
    const state: State = {
      ...f.get(),
      items: {
        ...f.get().items,
        [item]: { ...f.get().items[item]!, preview },
      },
    };
    // No catalog entry yet: catalog mode falls back to the Target URL.
    const catalog = run(state, {
      kind: "editItem",
      itemId: item,
      metadataMode: "catalog",
    }).state.items[item]!;
    expect(catalog).toMatchObject({ metadataMode: "catalog", preview });
  });

  it("editItem changes the content, Type and mode together, the mode last", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "Arrival" }) as [
      Id,
    ];
    const edited = run(f.get(), {
      kind: "editItem",
      itemId: item,
      targetUrl: "https://boxd.it/arrival",
      type: "film",
      metadataMode: "catalog",
    }).state.items[item]!;
    expect(edited).toMatchObject({
      targetUrl: "https://boxd.it/arrival",
      type: "film",
      metadataMode: "catalog",
    });
  });

  it("editItem refuses a metadata mode a Plain-text Item or a missing custom URL can't take", () => {
    const f = fixture();
    const [text, url] = f.step({
      kind: "addItemsFromLines",
      text: "Hades\nhttps://example.com/x",
    }) as [Id, Id];
    expectError(
      () =>
        apply(
          f.get(),
          { kind: "editItem", itemId: text, metadataMode: "catalog" },
          ctx,
        ),
      "invalid",
    );
    expectError(
      () =>
        apply(
          f.get(),
          { kind: "editItem", itemId: url, metadataMode: "custom" },
          ctx,
        ),
      "invalid",
    );
    // A Plain-text Item may be told `target`, which it already is.
    expect(
      apply(
        f.get(),
        { kind: "editItem", itemId: text, metadataMode: "target" },
        ctx,
      ).changed,
    ).toBe(false);
  });

  it("editItem refuses a Target URL that is not http(s)", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "a" }) as [Id];
    expectError(
      () =>
        apply(
          f.get(),
          { kind: "editItem", itemId: item, targetUrl: "not a url" },
          ctx,
        ),
      "invalid",
    );
  });

  it("editItem refuses text and a Target URL together", () => {
    const f = fixture();
    const [item] = f.step({ kind: "addItemsFromLines", text: "a" }) as [Id];
    expectError(
      () =>
        apply(
          f.get(),
          { kind: "editItem", itemId: item, text: "a", targetUrl: "https://x" },
          ctx,
        ),
      "invalid",
    );
  });

  it("deleteItem removes its Cards on every Board and its place in every Pile", () => {
    const f = fixture();
    const [item] = f.step({
      kind: "addItemsFromLines",
      text: "a\nb",
      listId: f.l1,
    }) as [Id];
    f.step({ kind: "placeItem", itemId: item, listId: f.l3, index: 0 });
    const withSource = addSource(f.get(), [item]);
    const { state } = run(withSource, { kind: "deleteItem", itemId: item });
    expect(state.items[item]).toBeUndefined();
    expect(cardItems(state, f.l1)).toEqual(["b"]);
    expect(state.lists[f.l3]!.cardIds).toEqual([]);
    expect(state.sources.s1!.itemIds).toEqual([]);
  });
});

describe("removeItemsInNoPile (§2)", () => {
  it("deletes an Item in no Pile, with its Cards, and keeps one still in a Pile", () => {
    const f = fixture();
    const [a, b] = f.step({
      kind: "addItemsFromLines",
      text: "a\nb",
      listId: f.l1,
    }) as [Id, Id];
    const state = addSource(f.get(), [b]);
    const tx = new Transaction(
      {
        ...state,
        items: {
          ...state.items,
          [a]: withoutOwnPile(state.items[a]!),
          [b]: {
            ...withoutOwnPile(state.items[b]!),
            origins: [{ sourceId: "s1", receivedIndex: 0 }],
          },
        },
      },
      ctx,
    );
    expect(removeItemsInNoPile(tx, [a, b])).toEqual(new Set([a]));
    const next = tx.finish().state;
    expectConsistent(next);
    expect(Object.keys(next.items)).toEqual([b]);
    expect(cardItems(next, f.l1)).toEqual(["b"]);
  });
});

describe("apply", () => {
  it("leaves untouched records and collections as they were", () => {
    const f = fixture();
    const { state } = apply(
      f.state,
      { kind: "renameList", listId: f.l1, title: "x" },
      ctx,
    );
    expect(state.boards).toBe(f.state.boards);
    expect(state.lists[f.l2]).toBe(f.state.lists[f.l2]);
  });

  it("reports an operation that changes nothing, with an empty inverse", () => {
    const f = fixture();
    const ids = f.step({
      kind: "addItemsFromLines",
      text: "a\nb",
      listId: f.l1,
    });
    const noOps: Operation[] = [
      { kind: "addItemsFromLines", text: " \n " },
      { kind: "moveCard", cardId: ids[2]!, toListId: f.l1, toIndex: 0 },
      { kind: "placeItem", itemId: ids[1]!, listId: f.l1, index: 1 },
      { kind: "renameList", listId: f.l1, title: "L1" },
      { kind: "editItem", itemId: ids[0]!, text: "a" },
      { kind: "editItem", itemId: ids[0]! },
      { kind: "reorderBoards", boardId: f.board, toIndex: 0 },
    ];
    for (const op of noOps) {
      const result = apply(f.get(), op, ctx);
      expect(result.changed).toBe(false);
      expect(result.state).toEqual(f.get());
      expect(result.inverse.patch).toEqual({});
    }
    expect(
      apply(f.get(), { kind: "renameList", listId: f.l1, title: "x" }, ctx)
        .changed,
    ).toBe(true);
  });

  it("stamps every record of one operation with the same time", () => {
    const f = fixture();
    const { state, createdIds } = apply(
      f.get(),
      { kind: "addItemsFromLines", text: "a\nb", listId: f.l1 },
      ctx,
    );
    const times = new Set([
      ...createdIds.map(
        (id) => (state.items[id] ?? state.cards[id])!.createdAt,
      ),
      state.lists[f.l1]!.updatedAt,
    ]);
    expect(times.size).toBe(1);
  });

  it("refuses a new id that is already in use", () => {
    const f = fixture();
    expectError(
      () =>
        apply(
          f.state,
          { kind: "createBoard", name: "Again" },
          { newId: () => f.board, now: () => 0 },
        ),
      "invalid",
    );
  });

  it("throws unknown-id for every kind of missing record", () => {
    const f = fixture();
    const ops: Operation[] = [
      { kind: "renameBoard", boardId: "x", name: "n" },
      { kind: "deleteBoard", boardId: "x" },
      { kind: "reorderBoards", boardId: "x", toIndex: 0 },
      { kind: "setBoardCompact", boardId: "x", compact: true },
      { kind: "setBoardSimple", boardId: "x", simple: true },
      { kind: "setBoardFilter", boardId: "x", filter: null },
      { kind: "renameList", listId: "x", title: "t" },
      { kind: "moveColumn", columnId: "x", toIndex: 0 },
      { kind: "moveList", listId: "x", newColumnAt: 0 },
      { kind: "addItemsFromLines", text: "a", listId: "x" },
      { kind: "placeItem", itemId: "x", listId: f.l1, index: 0 },
      { kind: "moveCard", cardId: "x", toListId: f.l1, toIndex: 0 },
      { kind: "deleteCard", cardId: "x" },
      { kind: "editCard", cardId: "x", note: "n" },
      { kind: "editItem", itemId: "x", text: "t" },
      { kind: "deleteItem", itemId: "x" },
    ];
    for (const op of ops)
      expectError(() => apply(f.state, op, ctx), "unknown-id");
  });
});

function addSource(state: State, itemIds: Id[]): State {
  const source: Source = {
    id: "s1",
    createdAt: 0,
    updatedAt: 0,
    kind: "text-file",
    name: "games.txt",
    config: { fileName: "games.txt" },
    type: "game",
    useSharedMetadata: false,
    includePrices: false,
    autoRefresh: false,
    lastRefreshedAt: null,
    itemIds,
  };
  const items: Record<Id, Item> = { ...state.items };
  itemIds.forEach((id, receivedIndex) => {
    items[id] = {
      ...items[id]!,
      origins: [{ sourceId: "s1", receivedIndex }],
      originalSourceId: "s1",
    };
  });
  return { ...state, items, sources: { s1: source } };
}
