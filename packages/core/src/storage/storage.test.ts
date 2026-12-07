import { describe, expect, it } from "vitest";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState } from "../model/state.ts";
import { apply } from "../ops/apply.ts";
import { changesOf } from "./changes.ts";
import { migrate, NewerSchemaError, type Schema } from "./schema.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

describe("changesOf", () => {
  it("names only the records and Settings fields the operation touched", () => {
    const board = apply(
      emptyState(),
      { kind: "createBoard", name: "Games" },
      ctx,
    );
    const boardId = board.createdIds[0]!;
    const list = apply(
      board.state,
      { kind: "addList", boardId, title: "Next" },
      ctx,
    );
    const listId = list.createdIds[0]!;

    expect(changesOf(board)).toEqual({
      boards: { [boardId]: board.state.boards[boardId] },
      settings: { boardOrder: [boardId], activeBoardId: boardId },
    });
    expect(changesOf(list)).toEqual({
      boards: { [boardId]: list.state.boards[boardId] },
      lists: { [listId]: list.state.lists[listId] },
    });
    // Undo: the removed List is `null`.
    expect(changesOf(apply(list.state, list.inverse, ctx))).toEqual({
      boards: { [boardId]: board.state.boards[boardId] },
      lists: { [listId]: null },
    });
  });
});

describe("migrate", () => {
  const mark = (from: number) => ({
    from,
    to: from + 1,
    migrate: (data: ReturnType<typeof emptyState>) => ({
      ...data,
      settings: {
        ...data.settings,
        boardOrder: [...data.settings.boardOrder, `from${from}`],
      },
    }),
  });
  const schema = { version: 3, migrations: [mark(1), mark(2)] } as Schema;

  it("runs the migrations from the data's version on, in order", () => {
    expect(migrate(emptyState(), 1, schema).settings).toMatchObject({
      boardOrder: ["from1", "from2"],
    });
    expect(migrate(emptyState(), 2, schema).settings).toMatchObject({
      boardOrder: ["from2"],
    });
  });

  it("refuses newer data and a gap in the migrations", () => {
    expect(() => migrate(emptyState(), 4, schema)).toThrow(NewerSchemaError);
    expect(() => migrate(emptyState(), 0, schema)).toThrow("No migration");
  });
});
