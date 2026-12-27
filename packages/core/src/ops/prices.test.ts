// The operations of SPEC §5.7: Show prices, the Manual price and "Include prices".
import { describe, expect, it } from "vitest";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState, type State } from "../model/state.ts";
import type { Id, SourceKind } from "../model/types.ts";
import { apply } from "./apply.ts";
import { OperationError } from "./errors.ts";
import type { Operation } from "./operation.ts";

let clock = 1000;
const ctx: Context = { newId: sequentialIds("p"), now: () => ++clock };

/** Applies an operation, and checks that undo gives back the state and redo the result. */
function run(state: State, op: Operation) {
  const result = apply(state, op, ctx);
  const undone = apply(result.state, result.inverse, ctx);
  expect(undone.state).toEqual(state);
  const redone = apply(undone.state, undone.inverse, ctx);
  expect(redone.state).toEqual(result.state);
  return result;
}

function withItem() {
  const { state, createdIds } = apply(
    emptyState(),
    { kind: "addItemsFromLines", text: "https://example.com/game" },
    ctx,
  );
  return { state, itemId: createdIds[0]! };
}

function withSource(kind: SourceKind, includePrices?: boolean) {
  const { state, createdIds } = apply(
    emptyState(),
    {
      kind: "addSource",
      source: {
        kind,
        name: "S",
        config: {},
        ...(includePrices === undefined ? {} : { includePrices }),
      },
      rows: [{ targetUrl: "https://example.com/a" }],
    },
    ctx,
  );
  return { state, sourceId: createdIds[0]! };
}

const expectInvalid = (fn: () => unknown) => {
  expect(fn).toThrow(OperationError);
};

describe("setBoardShowPrices", () => {
  it("a new Board shows prices; the toggle hides them, undoably", () => {
    const created = apply(
      emptyState(),
      { kind: "createBoard", name: "B" },
      ctx,
    );
    const boardId = created.createdIds[0] as Id;
    expect(created.state.boards[boardId]!.showPrices).toBe(true);
    const hidden = run(created.state, {
      kind: "setBoardShowPrices",
      boardId,
      showPrices: false,
    });
    expect(hidden.state.boards[boardId]!.showPrices).toBe(false);
    expect(hidden.changed).toBe(true);
    const again = run(hidden.state, {
      kind: "setBoardShowPrices",
      boardId,
      showPrices: false,
    });
    expect(again.changed).toBe(false);
  });
});

describe("editItem's manualPrice", () => {
  it("sets a Manual price typed now, keeps the fetched one, and clears it, each undoably", () => {
    const { state: base, itemId } = withItem();
    const fetched = { amount: 3599, currency: "EUR", fetchedAt: 1 };
    const state: State = {
      ...base,
      items: {
        ...base.items,
        [itemId]: {
          ...base.items[itemId]!,
          preview: { title: "T", site: "S", price: fetched, fetchedAt: 1 },
        },
      },
    };
    const set = run(state, {
      kind: "editItem",
      itemId,
      manualPrice: { amount: 2000, currency: "RON", originalAmount: 2500 },
    });
    const item = set.state.items[itemId]!;
    expect(item.manualPrice).toEqual({
      amount: 2000,
      currency: "RON",
      originalAmount: 2500,
      fetchedAt: clock - 2,
    });
    expect(item.preview?.price).toEqual(fetched);
    const cleared = run(set.state, {
      kind: "editItem",
      itemId,
      manualPrice: null,
    });
    expect(cleared.state.items[itemId]).not.toHaveProperty("manualPrice");
    expect(cleared.state.items[itemId]!.preview?.price).toEqual(fetched);
    const nothing = run(state, { kind: "editItem", itemId, manualPrice: null });
    expect(nothing.changed).toBe(false);
  });

  it.each([
    ["a fraction of a minor unit", { amount: 35.99, currency: "EUR" }],
    ["a negative amount", { amount: -1, currency: "EUR" }],
    [
      "a fractional original amount",
      { amount: 1, currency: "EUR", originalAmount: 1.5 },
    ],
    ["a currency that isn't a code", { amount: 1, currency: "€" }],
    ["a lower-case code", { amount: 1, currency: "eur" }],
  ])("refuses %s", (_name, manualPrice) => {
    const { state, itemId } = withItem();
    expectInvalid(() =>
      apply(state, { kind: "editItem", itemId, manualPrice }, ctx),
    );
  });
});

describe("includePrices", () => {
  it.each<[SourceKind, boolean]>([
    ["steam-wishlist", true],
    ["steam-library", false],
    ["letterboxd-zip", false],
    ["letterboxd-diary", false],
    ["gog-wishlist", true],
    ["gog-library", false],
    ["openlibrary-shelf", false],
    ["fake", false],
  ])("a new %s Source has includePrices %s", (kind, expected) => {
    const { state, sourceId } = withSource(kind);
    expect(state.sources[sourceId]!.includePrices).toBe(expected);
  });

  it("addSource takes it from the dialog, but not for a Letterboxd kind", () => {
    const { state, sourceId } = withSource("steam-library", true);
    expect(state.sources[sourceId]!.includePrices).toBe(true);
    expectInvalid(() => withSource("letterboxd-zip", true));
    expectInvalid(() => withSource("openlibrary-shelf", true));
    expect(
      withSource("letterboxd-diary", false).state.sources,
    ).not.toBeUndefined();
  });

  it("setSourceOptions changes it undoably, and refuses it for a Letterboxd kind", () => {
    const { state, sourceId } = withSource("steam-wishlist");
    const off = run(state, {
      kind: "setSourceOptions",
      sourceId,
      options: { includePrices: false },
    });
    expect(off.state.sources[sourceId]!.includePrices).toBe(false);
    const film = withSource("letterboxd-zip");
    expectInvalid(() =>
      apply(
        film.state,
        {
          kind: "setSourceOptions",
          sourceId: film.sourceId,
          options: { includePrices: true },
        },
        ctx,
      ),
    );
    const unchanged = run(film.state, {
      kind: "setSourceOptions",
      sourceId: film.sourceId,
      options: { includePrices: false },
    });
    expect(unchanged.changed).toBe(false);
  });
});
