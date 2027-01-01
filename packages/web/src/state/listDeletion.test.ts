import {
  apply,
  emptyState,
  sequentialIds,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { listDeletion } from "./listDeletion.ts";

describe("listDeletion", () => {
  it("counts a repeated Item once, and its Items' Cards in other Lists", () => {
    let time = 1;
    const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
    let state = emptyState();
    const step = (op: Operation): Id => {
      const result = apply(state, op, ctx);
      state = result.state;
      return result.createdIds[0]!;
    };
    const games = step({ kind: "createBoard", name: "Games" });
    const backlog = step({ kind: "createBoard", name: "Backlog" });
    const third = step({ kind: "createBoard", name: "Third" });
    const rpgs = step({ kind: "addList", boardId: games, title: "RPGs" });
    const old = step({ kind: "addList", boardId: backlog, title: "Old" });
    const more = step({ kind: "addList", boardId: third, title: "More" });
    const hades = step({
      kind: "addItemsFromLines",
      listId: rpgs,
      text: "Hades\nTunic",
    });
    step({ kind: "addItemsFromLines", listId: old, text: "Celeste" });
    for (const listId of [old, more])
      step({ kind: "placeItem", itemId: hades, listId, index: 0 });
    expect(listDeletion(state, state.lists[rpgs]!)).toEqual({
      cards: 2,
      items: 2,
      otherCards: 2,
    });

    // "Old" comes to the Board and brings a second Hades Card, which moves into RPGs.
    step({ kind: "moveListToBoard", listId: old, toBoardId: games });
    const cardId = state.lists[old]!.cardIds[0]!;
    step({ kind: "moveCard", cardId, toListId: rpgs, toIndex: 0 });
    expect(listDeletion(state, state.lists[rpgs]!)).toEqual({
      cards: 3,
      items: 2,
      otherCards: 1,
    });
  });
});
