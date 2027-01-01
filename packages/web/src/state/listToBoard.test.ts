import {
  apply,
  emptyState,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { movedToBoardText, neighbourList, otherBoards } from "./listToBoard.ts";

function setup() {
  let time = 1;
  const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): Id => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds[0]!;
  };
  const from = step({ kind: "createBoard", name: "Games" });
  const to = step({ kind: "createBoard", name: "Backlog" });
  const third = step({ kind: "createBoard", name: "Third" });
  const rpgs = step({ kind: "addList", boardId: from, title: "RPGs" });
  const there = step({ kind: "addList", boardId: to, title: "There" });
  const add = (listId: Id, text: string) =>
    step({ kind: "addItemsFromLines", listId, text });
  return { from, to, third, rpgs, there, add, step, get: () => state };
}

describe("otherBoards", () => {
  it("lists the other Boards in the Board picker's order", () => {
    const s = setup();
    s.step({ kind: "reorderBoards", boardId: s.third, toIndex: 0 });
    const state = s.get();
    expect(otherBoards(state, state.lists[s.rpgs]!).map((b) => b.id)).toEqual([
      s.third,
      s.to,
    ]);
  });

  it("leaves out a locked Board (§3.6)", () => {
    const s = setup();
    s.step({ kind: "setBoardLocked", boardId: s.to, locked: true });
    const state = s.get();
    expect(otherBoards(state, state.lists[s.rpgs]!).map((b) => b.id)).toEqual([
      s.third,
    ]);
  });
});

describe("movedToBoardText", () => {
  const text = (s: ReturnType<typeof setup>) => {
    const state = s.get();
    return movedToBoardText(state, state.lists[s.rpgs]!, state.boards[s.to]!);
  };

  it("counts the Cards Placed there already, a Duplicate's too", () => {
    const s = setup();
    s.add(s.rpgs, "https://store.example/hades\nhttps://store.example/tunic");
    expect(text(s)).toBe("Moved RPGs to Backlog.");
    s.add(s.there, "https://store.example/hades");
    expect(text(s)).toBe(
      "Moved RPGs to Backlog. 1 of its Cards was already on that Board, and now shows twice.",
    );
    s.add(s.there, "https://store.example/tunic");
    expect(text(s)).toBe(
      "Moved RPGs to Backlog. 2 of its Cards were already on that Board, and now show twice.",
    );
  });
});

describe("neighbourList", () => {
  it("gives the next List in reading order, or the previous for the last", () => {
    const s = setup();
    expect(neighbourList(s.get().boards[s.from], s.rpgs)).toBeUndefined();
    const second = s.step({ kind: "addList", boardId: s.from, title: "B" });
    const board = s.get().boards[s.from];
    expect(neighbourList(board, s.rpgs)).toBe(second);
    expect(neighbourList(board, second)).toBe(s.rpgs);
    expect(neighbourList(board, s.there)).toBeUndefined();
  });
});
