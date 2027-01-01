import {
  apply,
  emptyState,
  sequentialIds,
  type Id,
  type Operation,
  type Source,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import type { SourceRefresh } from "./session.ts";
import {
  AUTO_REFRESH_AGE_MS,
  OLD_REFRESH_DAYS,
  oldRefresh,
  refreshChanges,
  sourcesDueForAutoRefresh,
  VERY_OLD_REFRESH_DAYS,
} from "./sources.ts";

const source = (id: string, fields: Partial<Source>): Source => ({
  id,
  createdAt: 0,
  updatedAt: 0,
  kind: "fake",
  name: id,
  config: {},
  type: "mixed",
  useSharedMetadata: false,
  includePrices: false,
  autoRefresh: true,
  lastRefreshedAt: 0,
  itemIds: [],
  ...fields,
});

describe("sourcesDueForAutoRefresh", () => {
  it("picks Sources with automatic refresh on that are older than the age, or never refreshed", () => {
    const now = 10 * AUTO_REFRESH_AGE_MS;
    const state: State = {
      ...emptyState(),
      sources: {
        old: source("old", { lastRefreshedAt: now - AUTO_REFRESH_AGE_MS - 1 }),
        fresh: source("fresh", { lastRefreshedAt: now - AUTO_REFRESH_AGE_MS }),
        never: source("never", { lastRefreshedAt: null }),
        off: source("off", { autoRefresh: false, lastRefreshedAt: 0 }),
      },
    };
    expect(sourcesDueForAutoRefresh(state, now).sort()).toEqual([
      "never",
      "old",
    ]);
  });
});

describe("oldRefresh", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const refreshedAt = 1_000_000;
  const after = (ms: number) => oldRefresh(refreshedAt, refreshedAt + ms);

  it("is nothing up to and including 10 days, or for a time still to come", () => {
    expect(OLD_REFRESH_DAYS).toBe(10);
    expect(after(0)).toBeUndefined();
    expect(after(10 * DAY_MS)).toBeUndefined();
    expect(after(-40 * DAY_MS)).toBeUndefined();
  });

  it("is old after 10 days, up to and including 30", () => {
    expect(after(10 * DAY_MS + 1)).toEqual({
      level: "old",
      text: "10 days ago",
    });
    expect(after(12.9 * DAY_MS)).toEqual({ level: "old", text: "12 days ago" });
    expect(after(30 * DAY_MS)).toEqual({ level: "old", text: "30 days ago" });
  });

  it("is very old after 30 days", () => {
    expect(VERY_OLD_REFRESH_DAYS).toBe(30);
    expect(after(30 * DAY_MS + 1)).toEqual({
      level: "very-old",
      text: "30 days ago",
    });
    expect(after(400 * DAY_MS)).toEqual({
      level: "very-old",
      text: "400 days ago",
    });
  });
});

describe("refreshChanges", () => {
  /** What refreshing one Source changes. */
  const refreshChange = (state: State, refresh: SourceRefresh) =>
    refreshChanges(state, [refresh]).get(refresh.sourceId);

  it("counts the Items a refresh adds and removes, a repeated row once", () => {
    const ctx = { newId: sequentialIds("id"), now: () => 1 };
    const rows = (...texts: string[]) => texts.map((text) => ({ text }));
    const { state, createdIds } = apply(
      emptyState(),
      {
        kind: "addSource",
        source: { kind: "fake", name: "S", config: {} },
        rows: rows("a", "b", "c"),
      },
      ctx,
    );
    const sourceId = createdIds[0]!;
    expect(
      refreshChange(state, { sourceId, rows: rows("c", "d", "d", "a") }),
    ).toEqual({ added: 1, removed: 1, orphaned: 0 });
    expect(refreshChange(state, { sourceId, rows: [] })).toEqual({
      added: 0,
      removed: 3,
      orphaned: 0,
    });
  });

  it("counts a repeated Item as removed, as the refresh removes it", () => {
    const ctx = { newId: sequentialIds("id"), now: () => 1 };
    const rows = [{ text: "a" }, { text: "b" }];
    const { state, createdIds } = apply(
      emptyState(),
      {
        kind: "addSource",
        source: { kind: "fake", name: "S", config: {} },
        rows,
      },
      ctx,
    );
    const sourceId = createdIds[0]!;
    const itemId = state.sources[sourceId]!.itemIds[1]!;
    const edited = apply(state, { kind: "editItem", itemId, text: "a" }, ctx);
    const refresh = { sourceId, rows: [{ text: "a" }] };
    expect(refreshChange(edited.state, refresh)).toEqual({
      added: 0,
      removed: 1,
      orphaned: 0,
    });
    const after = apply(
      edited.state,
      { kind: "refreshSource", ...refresh },
      ctx,
    );
    expect(after.state.sources[sourceId]!.itemIds).toHaveLength(1);
  });

  it("counts the Items that become Orphans, one that two Piles hold only when both lose it", () => {
    const ctx = { newId: sequentialIds("id"), now: () => 1 };
    let state = emptyState();
    const run = (operation: Operation) => {
      const result = apply(state, operation, ctx);
      state = result.state;
      return result.createdIds;
    };
    const add = (...texts: string[]) =>
      run({
        kind: "addSource",
        source: { kind: "fake", name: "S", config: {} },
        rows: texts.map((text) => ({ text })),
      });
    const [first, a, b] = add("a", "b", "c") as [Id, Id, Id];
    const [second] = add("x") as [Id];
    const [boardId] = run({ kind: "createBoard", name: "B" }) as [Id];
    const [listId] = run({ kind: "addList", boardId, title: "L" }) as [Id];
    for (const itemId of [a, b])
      run({ kind: "placeItem", itemId, listId, index: 0 });
    // Item a is in both Piles, as after a merge.
    const shared = state.items[a]!;
    const other = state.sources[second]!;
    state = {
      ...state,
      items: {
        ...state.items,
        [a]: {
          ...shared,
          origins: [...shared.origins, { sourceId: second, receivedIndex: 1 }],
        },
      },
      sources: {
        ...state.sources,
        [second]: { ...other, itemIds: [...other.itemIds, a] },
      },
    };
    const refreshes = [first, second].map((sourceId) => ({
      sourceId,
      rows: [],
    }));
    expect(refreshChange(state, refreshes[0]!)).toEqual({
      added: 0,
      removed: 3,
      orphaned: 1,
    });
    expect([...refreshChanges(state, refreshes).values()]).toEqual([
      { added: 0, removed: 3, orphaned: 2 },
      { added: 0, removed: 2, orphaned: 1 },
    ]);
    // As the refresh itself does.
    run({
      kind: "batch",
      operations: refreshes.map((refresh) => ({
        kind: "refreshSource",
        ...refresh,
      })),
    });
    expect(
      Object.values(state.items)
        .filter((item) => item.ownPileId === "my-pile")
        .map((item) => item.id)
        .sort(),
    ).toEqual([a, b].sort());
  });

  it("has no entry for a Source that is gone", () => {
    const gone = { sourceId: "gone", rows: [] };
    expect(refreshChanges(emptyState(), [gone]).size).toBe(0);
  });
});
