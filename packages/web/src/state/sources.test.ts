import {
  apply,
  emptyState,
  sequentialIds,
  type Source,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  AUTO_REFRESH_AGE_MS,
  OLD_REFRESH_DAYS,
  oldRefresh,
  refreshChange,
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

describe("refreshChange", () => {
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
    ).toEqual({ added: 1, removed: 1 });
    expect(refreshChange(state, { sourceId, rows: [] })).toEqual({
      added: 0,
      removed: 3,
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
    });
    const after = apply(
      edited.state,
      { kind: "refreshSource", ...refresh },
      ctx,
    );
    expect(after.state.sources[sourceId]!.itemIds).toHaveLength(1);
  });
});
