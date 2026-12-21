import type { Board } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { listMoves } from "./listMoves.ts";

const board = (columns: string[][]): Board =>
  ({
    columns: columns.map((listIds, i) => ({ id: `col${i}`, listIds })),
  }) as unknown as Board;

describe("listMoves", () => {
  it("offers a List alone in the middle both stacks and both sides", () => {
    const m = listMoves(board([["a"], ["b"], ["c"]]), "b");
    expect(Object.keys(m).sort()).toEqual([
      "left",
      "right",
      "stackLeft",
      "stackRight",
    ]);
    expect(m.stackLeft).toEqual({
      kind: "moveList",
      listId: "b",
      toColumnId: "col0",
      toIndex: 1,
    });
    expect(m.left).toEqual({ kind: "moveList", listId: "b", newColumnAt: 0 });
  });

  it("offers a stacked List its Column's moves and leaving it on either side", () => {
    const m = listMoves(board([["a", "b", "c"]]), "b");
    expect(Object.keys(m).sort()).toEqual([
      "down",
      "left",
      "ownColumn",
      "right",
      "up",
    ]);
    expect(m.left).toEqual({ kind: "moveList", listId: "b", newColumnAt: 0 });
    expect(m.right).toEqual({ kind: "moveList", listId: "b", newColumnAt: 1 });
  });

  it("offers nothing for a List the Board doesn't hold", () => {
    expect(listMoves(board([["a"]]), "x")).toEqual({});
  });
});
