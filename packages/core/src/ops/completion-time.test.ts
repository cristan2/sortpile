// The operation of SPEC §5.8: the Manual completion time.
import { describe, expect, it } from "vitest";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState, type State } from "../model/state.ts";
import type { Item } from "../model/types.ts";
import { apply } from "./apply.ts";
import { OperationError } from "./errors.ts";
import type { Operation } from "./operation.ts";

const ctx: Context = { newId: sequentialIds("p"), now: () => 1 };

/** Applies an operation, and checks that undo gives back the state and redo the result. */
function run(state: State, op: Operation) {
  const result = apply(state, op, ctx);
  const undone = apply(result.state, result.inverse, ctx);
  expect(undone.state).toEqual(state);
  expect(apply(undone.state, undone.inverse, ctx).state).toEqual(result.state);
  return result;
}

function withGame() {
  const { state, createdIds } = apply(
    emptyState(),
    {
      kind: "addItemsFromLines",
      text: "https://store.steampowered.com/app/620/",
    },
    ctx,
  );
  const itemId = createdIds[0]!;
  const item: Item = {
    ...state.items[itemId]!,
    catalogEntry: {
      catalog: "igdb",
      id: "72",
      url: "https://www.igdb.com/games/portal-2",
    },
    completionTimes: { normally: 37309, gameId: "72", fetchedAt: 1 },
  };
  return { state: { ...state, items: { [itemId]: item } }, itemId, item };
}

describe("editItem's manualCompletionTime", () => {
  it("sets it, keeps the fetched times, and clears it, each undoably", () => {
    const { state, itemId, item } = withGame();
    const set = run(state, {
      kind: "editItem",
      itemId,
      manualCompletionTime: 30600,
    });
    expect(set.state.items[itemId]).toMatchObject({
      manualCompletionTime: 30600,
      completionTimes: item.completionTimes,
    });
    const cleared = run(set.state, {
      kind: "editItem",
      itemId,
      manualCompletionTime: null,
    });
    expect(cleared.state.items[itemId]).not.toHaveProperty(
      "manualCompletionTime",
    );
    expect(
      run(state, { kind: "editItem", itemId, manualCompletionTime: null })
        .changed,
    ).toBe(false);
  });

  it.each([0, -3600, 1.5, NaN])("refuses %d", (manualCompletionTime) => {
    const { state, itemId } = withGame();
    expect(() =>
      apply(state, { kind: "editItem", itemId, manualCompletionTime }, ctx),
    ).toThrow(OperationError);
  });

  it("a new Target URL drops the fetched times with their entry, and keeps the typed one", () => {
    const { state, itemId } = withGame();
    const typed = run(state, {
      kind: "editItem",
      itemId,
      manualCompletionTime: 30600,
    });
    const moved = run(typed.state, {
      kind: "editItem",
      itemId,
      targetUrl: "https://store.steampowered.com/app/413150/",
    }).state.items[itemId]!;
    expect(moved).not.toHaveProperty("completionTimes");
    expect(moved.manualCompletionTime).toBe(30600);
  });
});
