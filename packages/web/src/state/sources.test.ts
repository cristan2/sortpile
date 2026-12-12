import { emptyState, type Source, type State } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { AUTO_REFRESH_AGE_MS, sourcesDueForAutoRefresh } from "./sources.ts";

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
