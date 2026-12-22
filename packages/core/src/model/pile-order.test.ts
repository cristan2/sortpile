import { describe, expect, it } from "vitest";
import { apply } from "../ops/apply.ts";
import type { Operation } from "../ops/operation.ts";
import { sequentialIds, type Context } from "./ids.ts";
import { pileIdsInOrder } from "./pile-order.ts";
import { emptyState, type State } from "./state.ts";
import { MY_PILE_ID, type Id } from "./types.ts";

/** Sources A, B and C, added in that order, with a clock that ticks. */
function fixture() {
  let clock = 0;
  const ctx: Context = { newId: sequentialIds(), now: () => ++clock };
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result;
  };
  const add = (name: string): Id =>
    run({
      kind: "addSource",
      source: { kind: "fake", name, config: {} },
      rows: [],
    }).createdIds[0]!;
  const [a, b, c] = [add("A"), add("B"), add("C")];
  return { a, b, c, add, run, get: (): State => state };
}

describe("pileIdsInOrder and reorderPiles", () => {
  it("puts My pile first, then the Sources oldest first, until a Pile is moved", () => {
    const { a, b, c, get } = fixture();
    expect(pileIdsInOrder(get())).toEqual([MY_PILE_ID, a, b, c]);
    expect(get().settings.pilesPanelOrder).toEqual([]);
  });

  it("moves a Pile, My pile included, clamping the index, and undoes it", () => {
    const { a, b, c, run, get } = fixture();
    const first = run({ kind: "reorderPiles", pileId: c, toIndex: 0 });
    expect(pileIdsInOrder(get())).toEqual([c, MY_PILE_ID, a, b]);
    run({ kind: "reorderPiles", pileId: MY_PILE_ID, toIndex: 99 });
    expect(pileIdsInOrder(get())).toEqual([c, a, b, MY_PILE_ID]);
    run(first.inverse);
    expect(get().settings.pilesPanelOrder).toEqual([]);
  });

  it("changes nothing when the Pile is there already, and refuses an unknown one", () => {
    const { a, run } = fixture();
    expect(run({ kind: "reorderPiles", pileId: a, toIndex: 1 }).changed).toBe(
      false,
    );
    expect(() =>
      run({ kind: "reorderPiles", pileId: "gone", toIndex: 0 }),
    ).toThrow();
  });

  it("puts a Source added after a move last", () => {
    const { a, b, c, add, run, get } = fixture();
    run({ kind: "reorderPiles", pileId: MY_PILE_ID, toIndex: 3 });
    const d = add("D");
    expect(pileIdsInOrder(get())).toEqual([a, b, c, MY_PILE_ID, d]);
  });

  it("forgets a deleted Source's place, and undoing the delete brings it back", () => {
    const { a, b, c, run, get } = fixture();
    run({ kind: "reorderPiles", pileId: c, toIndex: 0 });
    const { inverse } = run({
      kind: "deleteSource",
      sourceId: c,
      keepCards: true,
    });
    expect(get().settings.pilesPanelOrder).toEqual([MY_PILE_ID, a, b]);
    run(inverse);
    expect(pileIdsInOrder(get())).toEqual([c, MY_PILE_ID, a, b]);
  });

  it("passes over ids that name no Pile, and lists a repeated one once", () => {
    const { a, b, c, get } = fixture();
    const settings = {
      ...get().settings,
      pilesPanelOrder: ["gone", b, MY_PILE_ID, b],
    };
    expect(pileIdsInOrder({ ...get(), settings }).toSorted()).toEqual(
      [MY_PILE_ID, a, b, c].toSorted(),
    );
  });
});
