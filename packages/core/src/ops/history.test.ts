import { describe, expect, it } from "vitest";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState } from "../model/state.ts";
import type { FilterChoice, Id, Settings } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { History, HISTORY_LIMIT } from "./history.ts";
import type { Operation } from "./operation.ts";

function testContext(): Context {
  let clock = 1000;
  return { newId: sequentialIds("id"), now: () => ++clock };
}

const newHistory = (limit?: number) =>
  new History(emptyState(), testContext(), limit);

const create = (history: History, op: Operation): Id =>
  history.do(op).createdIds[0]!;

/** Changes Settings the way the app does, outside any operation. */
function changeSettings(history: History, changes: Partial<Settings>): void {
  history.replaceState({
    ...history.state,
    settings: { ...history.state.settings, ...changes },
  });
}

/** A History with one Board and one List, both recorded. */
function withList() {
  const history = newHistory();
  const board = create(history, { kind: "createBoard", name: "B" });
  const list = create(history, {
    kind: "addList",
    boardId: board,
    title: "L",
  });
  return { history, board, list };
}

describe("History", () => {
  it("starts with nothing to undo or redo", () => {
    const history = newHistory();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBeUndefined();
    expect(history.redo()).toBeUndefined();
    expect(history.state).toEqual(emptyState());
  });

  it("undoes and redoes a sequence of several kinds", () => {
    const history = newHistory();
    const states = [history.state];
    const run = (op: Operation) => {
      const result = history.do(op);
      states.push(history.state);
      return result.createdIds;
    };
    const [board] = run({ kind: "createBoard", name: "B" }) as [Id];
    const [l1] = run({ kind: "addList", boardId: board, title: "1" }) as [Id];
    const [l2, c2] = run({ kind: "addList", boardId: board, title: "2" }) as [
      Id,
      Id,
    ];
    const [item, card] = run({
      kind: "addItemsFromLines",
      text: "a",
      listId: l1,
    }) as [Id, Id];
    run({ kind: "moveCard", cardId: card, toListId: l2, toIndex: 0 });
    run({ kind: "editCard", cardId: card, note: "n" });
    run({ kind: "editItem", itemId: item, text: "b" });
    run({ kind: "renameList", listId: l2, title: "Two" });
    run({ kind: "moveColumn", columnId: c2, toIndex: 0 });
    run({ kind: "moveList", listId: l1, toColumnId: c2, toIndex: 1 });
    run({ kind: "moveList", listId: l1, newColumnAt: 0 });
    run({ kind: "deleteList", listId: l2, keepItems: true });
    run({ kind: "deleteItem", itemId: item });
    run({ kind: "deleteBoard", boardId: board });

    for (let i = states.length - 2; i >= 0; i--) {
      expect(history.undo()?.state).toBe(history.state);
      expect(history.state).toEqual(states[i]);
    }
    expect(history.canUndo).toBe(false);
    for (let i = 1; i < states.length; i++) {
      expect(history.redo()?.state).toBe(history.state);
      expect(history.state).toEqual(states[i]);
    }
    expect(history.canRedo).toBe(false);
    history.undo();
    expect(history.state).toEqual(states.at(-2));
  });

  it("undoes a multi-line add as one step", () => {
    const { history, list } = withList();
    const before = history.state;
    history.do({ kind: "addItemsFromLines", text: "a\nb\nc", listId: list });
    expect(history.state.lists[list]!.cardIds).toHaveLength(3);
    history.undo();
    expect(history.state).toEqual(before);
  });

  it("clears the redo stack on a new operation", () => {
    const { history, list } = withList();
    history.undo();
    expect(history.canRedo).toBe(true);
    expect(history.state.lists[list]).toBeUndefined();
    history.do({ kind: "createBoard", name: "New" });
    expect(history.canRedo).toBe(false);
  });

  it("skips an operation that changes nothing, keeping the redo stack", () => {
    const { history, board } = withList();
    history.undo();
    const result = history.do({
      kind: "renameBoard",
      boardId: board,
      name: "B",
    });
    expect(result.changed).toBe(false);
    expect(history.canRedo).toBe(true);
    history.undo();
    expect(history.canUndo).toBe(false);
  });

  it("records nothing for an impossible operation", () => {
    const { history } = withList();
    history.undo();
    const before = history.state;
    expect(() =>
      history.do({ kind: "deleteList", listId: "no", keepItems: true }),
    ).toThrow(OperationError);
    expect(history.state).toBe(before);
    expect(history.canRedo).toBe(true);
  });

  it("keeps only the latest operations, up to the limit", () => {
    expect(HISTORY_LIMIT).toBe(200);
    const history = newHistory(3);
    const board = create(history, { kind: "createBoard", name: "0" });
    for (const name of ["1", "2", "3"])
      history.do({ kind: "renameBoard", boardId: board, name });
    let undone = 0;
    while (history.undo()) undone++;
    expect(undone).toBe(3);
    // The oldest operation, the createBoard, fell out.
    expect(history.state.boards[board]!.name).toBe("0");
  });

  it("drops an entry that no longer changes anything", () => {
    const { history, board, list } = withList();
    const before = history.state;
    history.do({ kind: "renameBoard", boardId: board, name: "Renamed" });
    history.replaceState(before);
    // The rename is already reverted, so this undoes the addList.
    expect(history.undo()?.changed).toBe(true);
    expect(history.state.lists[list]).toBeUndefined();
    history.redo();
    expect(history.canRedo).toBe(false);
  });

  it("keeps the history and unrelated Settings across replaceState", () => {
    const { history, list } = withList();
    changeSettings(history, { theme: "dark" });
    history.undo();
    expect(history.state.lists[list]).toBeUndefined();
    expect(history.state.settings.theme).toBe("dark");
  });

  it("never leaves the active Board naming a Board that is gone", () => {
    const history = newHistory();
    const first = create(history, { kind: "createBoard", name: "1" });
    const second = create(history, { kind: "createBoard", name: "2" });
    changeSettings(history, { activeBoardId: second });
    history.undo();
    expect(history.state.settings.activeBoardId).toBe(first);
    history.redo();
    expect(history.state.settings.activeBoardId).toBe(second);

    history.do({ kind: "deleteBoard", boardId: first });
    history.undo();
    changeSettings(history, { activeBoardId: first });
    history.redo();
    expect(history.state.settings.activeBoardId).toBe(second);
  });

  describe("operations of one step", () => {
    const filterOf = (history: History, board: Id) =>
      history.state.boards[board]!.filter;
    const choose = (
      history: History,
      boardId: Id,
      choice: FilterChoice | null,
      step?: object,
    ) =>
      history.do(
        {
          kind: "setBoardFilter",
          boardId,
          filter: choice && { hasDemo: choice },
        },
        step,
      );

    it("are undone and redone as one", () => {
      const { history, board, list } = withList();
      const before = history.state;
      const step = {};
      choose(history, board, "include", step);
      choose(history, board, "exclude", step);
      history.undo();
      expect(history.state).toEqual(before);
      history.redo();
      expect(filterOf(history, board)).toEqual({ hasDemo: "exclude" });
      history.undo();
      history.undo();
      expect(history.state.lists[list]).toBeUndefined();
    });

    it("leave nothing to undo when they end where they began", () => {
      const { history, board, list } = withList();
      const before = history.state;
      const step = {};
      choose(history, board, "include", step);
      expect(choose(history, board, null, step).changed).toBe(true);
      expect(history.state).toEqual(before);
      choose(history, board, "exclude", step);
      history.undo();
      expect(history.state).toEqual(before);
      history.undo();
      expect(history.state.lists[list]).toBeUndefined();
    });

    it("start a new entry after another step, another operation or an undo", () => {
      const { history, board } = withList();
      const step = {};
      choose(history, board, "include", step);
      choose(history, board, "exclude", {});
      history.undo();
      expect(filterOf(history, board)).toEqual({ hasDemo: "include" });

      choose(history, board, "exclude", step);
      history.do({ kind: "renameBoard", boardId: board, name: "New" });
      choose(history, board, "include", step);
      history.undo();
      expect(filterOf(history, board)).toEqual({ hasDemo: "exclude" });
      expect(history.state.boards[board]!.name).toBe("New");

      history.undo();
      choose(history, board, null, step);
      history.undo();
      expect(filterOf(history, board)).toEqual({ hasDemo: "exclude" });
    });

    it("keep the one before when the next is impossible", () => {
      const { history, board } = withList();
      const step = {};
      choose(history, board, "include", step);
      const state = history.state;
      expect(() => choose(history, "no", null, step)).toThrow(OperationError);
      expect(history.state).toBe(state);
      history.undo();
      expect(filterOf(history, board)).toBeNull();
    });
  });

  it("undoes a batch in one step, and applies none of an impossible one", () => {
    const { history, list } = withList();
    const [item, card] = history.do({
      kind: "addItemsFromLines",
      text: "Hades",
      listId: list,
    }).createdIds as [Id, Id];
    const before = history.state;
    expect(() =>
      history.do({
        kind: "batch",
        operations: [
          { kind: "editCard", cardId: card, note: "n" },
          { kind: "editItem", itemId: item, targetUrl: "no" },
        ],
      }),
    ).toThrow(OperationError);
    expect(history.state).toBe(before);

    history.do({
      kind: "batch",
      operations: [
        { kind: "editCard", cardId: card, note: "n" },
        { kind: "editItem", itemId: item, text: "Hades II" },
      ],
    });
    expect(history.state.cards[card]!.note).toBe("n");
    expect(history.state.items[item]!.text).toBe("Hades II");
    history.undo();
    expect(history.state.cards[card]).toBe(before.cards[card]);
    expect(history.state.items[item]).toBe(before.items[item]);
  });

  it("refuses a batch or a restore inside a batch", () => {
    const { history } = withList();
    const inner: Operation[] = [
      { kind: "batch", operations: [] },
      { kind: "restore", patch: {} },
    ];
    for (const part of inner) {
      expect(() => history.do({ kind: "batch", operations: [part] })).toThrow(
        OperationError,
      );
    }
  });
});
