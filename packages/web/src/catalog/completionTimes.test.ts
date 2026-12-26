import {
  apply,
  COMPLETION_TIMES_MAX_AGE_MS,
  emptyState,
  sequentialIds,
  type CompletionTimesAnswer,
  type FetchedCompletionTimes,
  type State,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { SessionEndedError } from "../access/access.ts";
import { TooManyRequestsError } from "../rateLimit.ts";
import { MAX_RETRIES, RETRY_DELAY_MS } from "./batchAsker.ts";
import {
  CompletionTimesLoader,
  itemsWithCompletionTimes,
  type CompletionTimesLoaderOptions,
} from "./completionTimes.ts";

const NOW = 1_000_000;

/** A State with one game per IGDB game id, each with its catalog entry. */
function stateWith(...gameIds: string[]): State {
  const { state } = apply(
    emptyState(),
    {
      kind: "addItemsFromLines",
      text: gameIds
        .map((_, n) => `https://store.steampowered.com/app/${n + 1}/`)
        .join("\n"),
    },
    { newId: sequentialIds(), now: () => 1 },
  );
  const items = Object.values(state.items).map((item, n) => ({
    ...item,
    catalogEntry: {
      catalog: "igdb" as const,
      id: gameIds[n]!,
      url: `https://www.igdb.com/games/${gameIds[n]}`,
    },
  }));
  return { ...state, items: Object.fromEntries(items.map((i) => [i.id, i])) };
}

/** A loader whose stored times land in its State, as the Session's do. */
function setup(
  initial: State,
  answer: (gameId: string) => CompletionTimesAnswer = (id) => ({
    normally: Number(id) * 3600,
    count: 1,
  }),
  options: CompletionTimesLoaderOptions = {},
) {
  let state = initial;
  const fetch = vi.fn(async (gameIds: readonly string[]) => ({
    times: gameIds.map(answer),
  }));
  const loader = new CompletionTimesLoader(
    {
      state: () => state,
      fetch,
      store: (times) => {
        state = {
          ...state,
          items: { ...state.items, ...itemsWithCompletionTimes(state, times) },
        };
      },
    },
    { now: () => NOW, ...options },
  );
  return {
    loader,
    fetch,
    asked: () => fetch.mock.calls.map(([gameIds]) => gameIds),
    times: () => Object.values(state.items).map((i) => i.completionTimes),
    set: (next: State) => (state = next),
    state: () => state,
  };
}

describe("CompletionTimesLoader (§5.8)", () => {
  it("asks for each game once, in batches, and stores the times with their game and date", async () => {
    const s = setup(stateWith("1", "2", "1", "3"), undefined, { batchSize: 2 });
    await s.loader.load();
    expect(s.asked()).toEqual([["1", "2"], ["3"]]);
    expect(s.times()).toEqual(
      ["1", "2", "1", "3"].map((gameId) => ({
        normally: Number(gameId) * 3600,
        count: 1,
        gameId,
        fetchedAt: NOW,
      })),
    );
  });

  it("keeps 'none' with its date, and asks again only once it is old", async () => {
    let now = NOW;
    const s = setup(stateWith("1"), () => null, { now: () => now });
    await s.loader.load();
    expect(s.times()).toEqual([{ gameId: "1", fetchedAt: NOW }]);
    now = NOW + COMPLETION_TIMES_MAX_AGE_MS;
    await s.loader.load();
    expect(s.fetch).toHaveBeenCalledTimes(1);
    now++;
    await s.loader.load();
    expect(s.fetch).toHaveBeenCalledTimes(2);
    expect(s.times()).toEqual([{ gameId: "1", fetchedAt: now }]);
  });

  it("gives an Item that gets an answered game its times without asking", async () => {
    const s = setup(stateWith("1"));
    await s.loader.load();
    s.set(stateWith("1"));
    await s.loader.load();
    expect(s.fetch).toHaveBeenCalledTimes(1);
    expect(s.times()[0]?.normally).toBe(3600);
  });

  it("asks nothing for given Items that need nothing", async () => {
    const s = setup(stateWith("1"));
    await s.loader.load([]);
    await s.loader.load(["gone"]);
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it("doesn't ask again this session about a game answered with an error, and keeps its old times", async () => {
    const old: FetchedCompletionTimes = {
      normally: 60,
      gameId: "1",
      fetchedAt: NOW - COMPLETION_TIMES_MAX_AGE_MS - 1,
    };
    const base = stateWith("1");
    const state = {
      ...base,
      items: itemsWithCompletionTimes(base, new Map([["1", old]])),
    };
    const s = setup(state, () => ({ error: "No" }));
    await s.loader.load();
    await s.loader.load();
    expect(s.fetch).toHaveBeenCalledTimes(1);
    expect(s.times()).toEqual([old]);
  });

  it("asks a retryLater game, or a failed request, again after the pause, a few times", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const s = setup(stateWith("1"), () => ({ error: "x", retryLater: true }));
      s.fetch.mockRejectedValueOnce(new Error("offline"));
      await s.loader.load();
      for (let retry = 1; retry <= MAX_RETRIES + 1; retry++)
        await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(s.fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("waits out a 429, then sends the same request", async () => {
    vi.useFakeTimers();
    try {
      const s = setup(stateWith("1"));
      s.fetch.mockRejectedValueOnce(new TooManyRequestsError(5000));
      void s.loader.load();
      await vi.advanceTimersByTimeAsync(4999);
      expect(s.fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(s.asked()).toEqual([["1"], ["1"]]);
      expect(s.times()[0]?.normally).toBe(3600);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks nothing more once the session has ended", async () => {
    const s = setup(stateWith("1"));
    s.fetch.mockRejectedValueOnce(new SessionEndedError());
    await s.loader.load();
    await s.loader.load();
    expect(s.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("itemsWithCompletionTimes", () => {
  it("changes only the Items of the games given, and not those with newer times", () => {
    const state = stateWith("1", "2");
    const [first] = Object.keys(state.items);
    const at = (fetchedAt: number) =>
      new Map([["1", { normally: 60, gameId: "1", fetchedAt }]]);
    const changed = itemsWithCompletionTimes(state, at(5));
    expect(Object.keys(changed)).toEqual([first]);
    const next = { ...state, items: { ...state.items, ...changed } };
    expect(itemsWithCompletionTimes(next, at(4))).toEqual({});
  });
});
