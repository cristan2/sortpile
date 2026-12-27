import {
  apply,
  emptyState,
  openLibraryEntry,
  sequentialIds,
  type CatalogEntry,
  type CatalogMatch,
  type CatalogQuery,
  type ItemType,
  type SourceRow,
  type State,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { catalogQueryKey } from "./items.ts";
import { SessionEndedError } from "../access/access.ts";
import { TooManyRequestsError } from "../rateLimit.ts";
import { MAX_RETRIES, RETRY_DELAY_MS } from "./batchAsker.ts";
import { CatalogMatcher } from "./matcher.ts";

const film = (n: number): SourceRow => ({
  targetUrl: `https://boxd.it/${n}`,
  catalogQuery: { title: `Film ${n}`, year: 2000 + n },
});

/** A State with a film Source delivering the given rows. */
function stateWith(rows: readonly SourceRow[], type: ItemType = "film"): State {
  return apply(
    emptyState(),
    {
      kind: "addSource",
      source: {
        kind: "fake",
        name: "Films",
        config: {},
        type,
        useSharedMetadata: true,
      },
      rows,
    },
    { newId: sequentialIds(), now: () => 1 },
  ).state;
}

const entryOf = (query: CatalogQuery): CatalogEntry => ({
  catalog: "tmdb",
  id: catalogQueryKey(query),
  url: `https://www.themoviedb.org/movie/${catalogQueryKey(query)}`,
});

/** A matcher over `state`, whose server answers each query with `answer`. */
function setup(
  state: State,
  answer: (query: CatalogQuery, index: number) => CatalogMatch = entryOf,
  options: { batchSize?: number; maxRetries?: number } = {},
) {
  const requests: CatalogQuery[][] = [];
  const fetch = vi.fn(async (sent: readonly CatalogQuery[]) => {
    requests.push([...sent]);
    await new Promise((resolve) => setTimeout(resolve));
    return { matches: sent.map((q, i) => answer(q, i)) };
  });
  const stored = new Map<string, CatalogEntry>();
  const store = vi.fn((entries: ReadonlyMap<string, CatalogEntry>) => {
    for (const [k, e] of entries) stored.set(k, e);
  });
  const matcher = new CatalogMatcher(
    { state: () => state, fetch, store },
    options,
  );
  return { matcher, fetch, store, stored, requests };
}

describe("CatalogMatcher", () => {
  it("asks for the films with a query, in batches, and stores the entries found", async () => {
    const state = stateWith([
      film(1),
      { targetUrl: "https://www.imdb.com/title/tt0816692/" },
      { targetUrl: "https://example.com/no-query" },
      film(2),
    ]);
    const { matcher, requests, stored } = setup(state, entryOf, {
      batchSize: 2,
    });
    await matcher.load();
    expect(requests).toEqual([
      [film(1).catalogQuery, { imdbId: "tt0816692" }],
      [film(2).catalogQuery],
    ]);
    expect([...stored.keys()]).toEqual([
      "title:2001:film 1",
      "imdb:tt0816692",
      "title:2002:film 2",
    ]);
  });

  it("asks titles that differ only in case once", async () => {
    const state = stateWith([
      film(1),
      {
        targetUrl: "https://boxd.it/x",
        catalogQuery: { title: "FILM 1", year: 2001 },
      },
    ]);
    const { matcher, requests } = setup(state);
    await matcher.load();
    expect(requests).toEqual([[film(1).catalogQuery]]);
  });

  it("asks nothing for Items without a Catalog, or that a game's Catalog can't be asked with", async () => {
    for (const state of [
      stateWith([film(1)], "product"),
      stateWith([film(1)], "game"),
      stateWith([{ targetUrl: "https://www.gog.com/en/game/limbo" }], "game"),
    ]) {
      const { matcher, fetch } = setup(state);
      await matcher.load();
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it("asks for games by the appid of their Steam Target URL", async () => {
    const state = stateWith(
      [
        { targetUrl: "https://store.steampowered.com/app/620/Portal_2/" },
        { targetUrl: "https://store.steampowered.com/app/413150" },
      ],
      "game",
    );
    const { matcher, requests, stored } = setup(state);
    await matcher.load();
    expect(requests).toEqual([
      [{ steamAppId: "620" }, { steamAppId: "413150" }],
    ]);
    expect([...stored.keys()]).toEqual(["steam:620", "steam:413150"]);
  });

  it("asks each query at most once a session, and gives a found entry again without asking", async () => {
    const state = stateWith([film(1), film(2), film(3)]);
    const { matcher, requests, store } = setup(state, (q, i) =>
      i === 0 ? entryOf(q) : i === 1 ? null : { error: "Down" },
    );
    await matcher.load();
    expect(requests).toHaveLength(1);
    store.mockClear();
    await matcher.load();
    expect(requests).toHaveLength(1);
    // The Item still lacks the entry in this State, so it is given again, from memory.
    expect(store).toHaveBeenCalledWith(
      new Map([["title:2001:film 1", entryOf(film(1).catalogQuery!)]]),
    );
  });

  it("asks a retryLater query again while requests bring something, and leaves it otherwise", async () => {
    const state = stateWith([film(1), film(2)]);
    let calls = 0;
    const { matcher, requests } = setup(
      state,
      (q, i) => {
        if (i === 0 && calls++ === 0) return entryOf(q);
        return { error: "Busy", retryLater: true };
      },
      { maxRetries: 0 },
    );
    await matcher.load();
    // First request: one found, one later; second: nothing answered, so it stops.
    expect(requests).toEqual([
      [film(1).catalogQuery, film(2).catalogQuery],
      [film(2).catalogQuery],
    ]);
    await matcher.load();
    expect(requests).toHaveLength(3);
  });

  it("leaves the queries of a failed request to the next pass once its tries are spent", async () => {
    const state = stateWith([film(1)]);
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ matches: [null] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const matcher = new CatalogMatcher(
      { state: () => state, fetch, store: () => {} },
      { maxRetries: 0 },
    );
    await matcher.load();
    expect(matcher.isWaiting(Object.values(state.items)[0]!)).toBe(false);
    await matcher.load();
    expect(fetch).toHaveBeenCalledTimes(2);
    // Answered now: not asked again this session.
    await matcher.load();
    expect(fetch).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("asks a failed request again after the pause, in the same session", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const state = stateWith([film(1)]);
      const stored = new Map<string, CatalogEntry>();
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockImplementation(async (sent: readonly CatalogQuery[]) => ({
          matches: sent.map(entryOf),
        }));
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: (entries) => entries.forEach((e, k) => stored.set(k, e)),
      });
      await matcher.load();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(matcher.isWaiting(Object.values(state.items)[0]!)).toBe(true);
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS - 1);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(stored.size).toBe(1);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("stops asking a failing query after the last try", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const state = stateWith([film(1)]);
      const fetch = vi.fn().mockRejectedValue(new Error("offline"));
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: () => {},
      });
      await matcher.load();
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 10);
      expect(fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
      expect(matcher.isWaiting(Object.values(state.items)[0]!)).toBe(false);
      // Left to the next pass, which asks it again (§12.2).
      await matcher.load();
      expect(fetch).toHaveBeenCalledTimes(2 + MAX_RETRIES);
      matcher.stop();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("counts a query waiting for its retry as waiting, until its last try is spent", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const state = stateWith([film(1)]);
      const item = Object.values(state.items)[0]!;
      const fetch = vi.fn().mockRejectedValue(new Error("offline"));
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: () => {},
      });
      await matcher.load();
      for (let retry = 0; retry < MAX_RETRIES; retry++) {
        // Between two tries: nothing under way, a timer waiting.
        expect(matcher.isWaiting(item)).toBe(true);
        await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      }
      expect(fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
      expect(matcher.isWaiting(item)).toBe(false);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("stops counting a waiting retry when the session ends", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const state = stateWith([film(1)]);
      const item = Object.values(state.items)[0]!;
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockRejectedValue(new SessionEndedError());
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: () => {},
      });
      await matcher.load();
      expect(matcher.isWaiting(item)).toBe(true);
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(matcher.isWaiting(item)).toBe(false);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("drops a waiting retry when it stops", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const state = stateWith([film(1)]);
      const fetch = vi.fn().mockRejectedValue(new Error("offline"));
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: () => {},
      });
      await matcher.load();
      matcher.stop();
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 10);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("asks a query answered retryLater again after the pause, and leaves it for the next pass after the last try", async () => {
    vi.useFakeTimers();
    try {
      const state = stateWith([film(1)]);
      const fetch = vi.fn(async (sent: readonly CatalogQuery[]) => ({
        matches: sent.map(() => ({ error: "Busy", retryLater: true as const })),
      }));
      const matcher = new CatalogMatcher({
        state: () => state,
        fetch,
        store: () => {},
      });
      await matcher.load();
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 10);
      expect(fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
      expect(matcher.isWaiting(Object.values(state.items)[0]!)).toBe(false);
      await matcher.load();
      expect(fetch).toHaveBeenCalledTimes(2 + MAX_RETRIES);
      matcher.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts a query as waiting from when it is queued until its request settles, answered or failed", async () => {
    const state = stateWith([film(1), film(2), film(3)]);
    const items = Object.values(state.items);
    const { matcher } = setup(state, (q, i) =>
      i === 0 ? entryOf(q) : i === 1 ? null : { error: "Down" },
    );
    expect(items.some((item) => matcher.isWaiting(item))).toBe(false);
    const done = matcher.load();
    expect(items.every((item) => matcher.isWaiting(item))).toBe(true);
    await done;
    expect(items.some((item) => matcher.isWaiting(item))).toBe(false);
  });

  it("tells when the waiting set may have changed", async () => {
    const onchange = vi.fn();
    const state = stateWith([film(1)]);
    const matcher = new CatalogMatcher({
      state: () => state,
      fetch: async (sent) => ({ matches: sent.map(entryOf) }),
      store: () => {},
      onchange,
    });
    await matcher.load();
    expect(onchange).toHaveBeenCalledTimes(2);
  });

  it("knows the entry of an Open Library work without asking", async () => {
    const work = (id: string): SourceRow => ({
      targetUrl: `https://openlibrary.org/works/${id}`,
    });
    const { matcher, requests, stored } = setup(
      stateWith([work("OL893414W")], "book"),
    );
    await matcher.load();
    expect(requests).toEqual([]);
    expect([...stored.values()]).toEqual([openLibraryEntry("OL893414W")]);
  });

  it("waits out a request limit, then carries on with every query", async () => {
    vi.useFakeTimers();
    try {
      const { matcher, fetch, stored } = setup(
        stateWith([film(1), film(2), film(3)]),
        entryOf,
        { batchSize: 2 },
      );
      fetch.mockImplementationOnce(() =>
        Promise.reject(new TooManyRequestsError(3000)),
      );
      const loading = matcher.load();
      await vi.advanceTimersByTimeAsync(2999);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.runAllTimersAsync();
      await loading;
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(stored.size).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("settles when a request limit's answer comes after it stopped", async () => {
    const { matcher, fetch } = setup(stateWith([film(1)]), entryOf);
    fetch.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve));
      throw new TooManyRequestsError(60_000);
    });
    const loading = matcher.load();
    matcher.stop();
    await loading;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops at an ended session, and leaves the queries unanswered", async () => {
    const state = stateWith([film(1), film(2), film(3)]);
    const { matcher, fetch } = setup(state, entryOf, { batchSize: 2 });
    fetch.mockImplementationOnce(() => Promise.reject(new SessionEndedError()));
    await matcher.load();
    await matcher.load();
    expect(fetch).toHaveBeenCalledTimes(1);
    const waiting = Object.values(state.items).filter((item) =>
      matcher.isWaiting(item),
    );
    expect(waiting).toEqual([]);
  });
});
