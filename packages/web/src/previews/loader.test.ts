import {
  apply,
  emptyState,
  sequentialIds,
  type FetchedPreview,
  type Item,
  type PreviewResult,
  type PreviewsResponse,
  type State,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { SessionEndedError } from "../access/access.ts";
import { TooManyRequestsError } from "../rateLimit.ts";
import { PreviewLoader } from "./loader.ts";

const NOW = 1_000_000;
const MAX_AGE = 1000;
const PRICE_MAX_AGE = 100;
const COUNTRY = "RO";

/** A State whose My pile holds the given lines, in order. */
function stateWith(lines: readonly string[]): State {
  return apply(
    emptyState(),
    { kind: "addItemsFromLines", text: lines.join("\n") },
    { newId: sequentialIds(), now: () => 1 },
  ).state;
}

const url = (n: number) => `https://example.com/${n}`;
const urls = (count: number) =>
  Array.from({ length: count }, (_, i) => url(i + 1));

const preview = (title: string): FetchedPreview => ({
  title,
  site: "example.com",
  fetchedAt: NOW,
});

/** A loader over `state`, whose server answers each URL with `answer` and whose store records what it got. */
function setup(
  state: State,
  answer: (url: string, index: number) => PreviewResult | undefined = (u) =>
    preview(u),
  options: { batchSize?: number; maxParallel?: number } = {},
) {
  const requests: string[][] = [];
  const countries: string[] = [];
  let running = 0;
  let mostRunning = 0;
  const fetch = vi.fn(async (sent: readonly string[], country: string) => {
    requests.push([...sent]);
    countries.push(country);
    running++;
    mostRunning = Math.max(mostRunning, running);
    await new Promise((resolve) => setTimeout(resolve));
    running--;
    const previews: Record<string, PreviewResult> = {};
    for (const [index, u] of sent.entries()) {
      const result = answer(u, index);
      if (result !== undefined) previews[u] = result;
    }
    return { previews } satisfies PreviewsResponse;
  });
  const stored = new Map<string, FetchedPreview>();
  const store = vi.fn((fetched: ReadonlyMap<string, FetchedPreview>) => {
    for (const [u, p] of fetched) stored.set(u, p);
  });
  const loader = new PreviewLoader(
    { state: () => state, fetch, store, country: () => COUNTRY },
    {
      maxAge: MAX_AGE,
      priceMaxAge: PRICE_MAX_AGE,
      now: () => NOW,
      ...options,
    },
  );
  return {
    loader,
    fetch,
    store,
    stored,
    requests,
    countries,
    mostRunning: () => mostRunning,
  };
}

describe("PreviewLoader", () => {
  it("asks for the Items without a preview, skipping Plain-text Items, and stores what comes back", async () => {
    const { loader, requests, stored } = setup(
      stateWith([url(1), "Some text", url(2)]),
    );
    await loader.load();
    expect(requests).toEqual([[url(1), url(2)]]);
    expect([...stored.keys()]).toEqual([url(1), url(2)]);
  });

  it("never asks for a Letterboxd page, whose preview comes with its Source row", async () => {
    const { loader, requests } = setup(
      stateWith([
        "https://boxd.it/1Rk2",
        "https://letterboxd.com/film/hot-fuzz/",
        url(1),
      ]),
    );
    await loader.load();
    expect(requests).toEqual([[url(1)]]);
  });

  it("asks again only for previews older than the maximum age", async () => {
    let state = stateWith([url(1), url(2), url(3)]);
    const [a, b, c] = Object.values(state.items);
    state = {
      ...state,
      items: {
        ...state.items,
        [a!.id]: {
          ...a!,
          preview: { ...preview("Fresh"), fetchedAt: NOW - MAX_AGE },
        },
        [b!.id]: {
          ...b!,
          preview: { ...preview("Old"), fetchedAt: NOW - MAX_AGE - 1 },
        },
        [c!.id]: c!,
      },
    };
    const { loader, requests } = setup(state);
    await loader.load();
    expect(requests).toEqual([[url(2), url(3)]]);
  });

  it("asks again for a Price older than the price age, or for another Store country, while its Prices are included", async () => {
    let state = stateWith(urls(5));
    const [fresh, old, other, excluded, failing] = Object.values(state.items);
    const price = (fetchedAt: number, country = COUNTRY) => ({
      amount: 999,
      currency: "EUR",
      fetchedAt,
      country,
    });
    const priced = (fetchedAt: number, country?: string) => ({
      ...preview("Priced"),
      price: price(fetchedAt, country),
    });
    // The cast is needed: the rest type loses that an Item has either a text or a Target URL.
    const { ownPileId, ...rest } = excluded!;
    expect(ownPileId).toBeDefined();
    const inNoOwnPile = rest as Item;
    state = {
      ...state,
      items: {
        [fresh!.id]: { ...fresh!, preview: priced(NOW - PRICE_MAX_AGE) },
        [old!.id]: { ...old!, preview: priced(NOW - PRICE_MAX_AGE - 1) },
        [other!.id]: { ...other!, preview: priced(NOW, "US") },
        // In no Pile that includes prices: its Price isn't kept fresh.
        [excluded!.id]: {
          ...inNoOwnPile,
          preview: priced(NOW - PRICE_MAX_AGE - 1),
        },
        [failing!.id]: {
          ...failing!,
          preview: priced(NOW - PRICE_MAX_AGE - 1),
        },
      },
    };
    const { loader, requests, countries, stored } = setup(state, (u) =>
      u === url(5)
        ? { error: "Steam has no store page for this app" }
        : preview(u),
    );
    await loader.load();
    expect(requests).toEqual([[url(2), url(3), url(5)]]);
    expect(countries).toEqual([COUNTRY]);
    // A failed fetch stores nothing, so the Item keeps its old Price.
    expect([...stored.keys()]).toEqual([url(2), url(3)]);
  });

  it("after the Store country changes, asks again for a Steam game with no Price or no country, not a generic page", async () => {
    const steam = (n: number) => `https://store.steampowered.com/app/${n}/`;
    let state = stateWith([steam(10), steam(20), steam(30), url(4), steam(50)]);
    const [noPrice, noCountry, same, generic, other] = Object.values(
      state.items,
    );
    const price = {
      amount: 999,
      currency: "EUR",
      fetchedAt: NOW,
      country: COUNTRY,
    };
    state = {
      ...state,
      items: {
        // Answered for another country, with no Price.
        [noPrice!.id]: {
          ...noPrice!,
          preview: { ...preview("A"), country: "US" },
        },
        // Fetched before the country was kept, and had no Price.
        [noCountry!.id]: { ...noCountry!, preview: preview("B") },
        [same!.id]: {
          ...same!,
          preview: { ...preview("C"), country: COUNTRY },
        },
        [generic!.id]: { ...generic!, preview: preview("D") },
        [other!.id]: {
          ...other!,
          preview: { ...preview("E"), price, country: "US" },
        },
      },
    };
    const { loader, requests } = setup(state);
    await loader.load();
    expect(requests).toEqual([[steam(10), steam(20), steam(50)]]);
  });

  it("asks only for the given Items, and only once for a URL several Items share", async () => {
    const state = stateWith([url(1), url(2), url(3)]);
    const [first, , third] = Object.keys(state.items);
    const { loader, requests } = setup(state);
    await loader.load([first!, third!, first!]);
    expect(requests).toEqual([[url(1), url(3)]]);
  });

  it("cuts requests into batches and keeps to the cap on requests under way", async () => {
    const { loader, requests, mostRunning } = setup(
      stateWith(urls(7)),
      undefined,
      {
        batchSize: 2,
        maxParallel: 2,
      },
    );
    await loader.load();
    expect(requests.map((r) => r.length)).toEqual([2, 2, 2, 1]);
    expect(requests.flat()).toEqual(urls(7));
    expect(mostRunning()).toBe(2);
  });

  it("doesn't ask for a URL already in a request", async () => {
    const { loader, requests } = setup(stateWith(urls(2)));
    const first = loader.load();
    const second = loader.load();
    await Promise.all([first, second]);
    expect(requests).toEqual([urls(2)]);
  });

  it("doesn't ask again this session for a URL the server answered with an error, or left out", async () => {
    const { loader, requests, stored } = setup(stateWith(urls(3)), (u) =>
      u === url(1)
        ? { error: "Not found" }
        : u === url(2)
          ? undefined
          : preview(u),
    );
    await loader.load();
    await loader.load();
    // The state here never takes what was stored, so only the URL that has a preview is asked again.
    expect(requests).toEqual([urls(3), [url(3)]]);
    expect([...stored.keys()]).toEqual([url(3)]);
  });

  it("asks again at once for `retryLater` URLs while each request brings something", async () => {
    // Like the server, which fetches only so many new URLs per request: here, two.
    const { loader, requests, stored } = setup(
      stateWith(urls(5)),
      (u, index) =>
        index < 2 ? preview(u) : { error: "Busy", retryLater: true },
    );
    await loader.load();
    expect(requests).toEqual([urls(5), urls(5).slice(2), urls(5).slice(4)]);
    expect(stored.size).toBe(5);
  });

  it("leaves `retryLater` URLs to the next pass when a request brought nothing", async () => {
    let busy = true;
    const { loader, requests, stored } = setup(stateWith(urls(2)), (u) =>
      busy ? { error: "Busy", retryLater: true } : preview(u),
    );
    await loader.load();
    expect(requests).toHaveLength(1);
    busy = false;
    await loader.load();
    expect(requests).toHaveLength(2);
    expect(stored.size).toBe(2);
  });

  it("leaves the URLs of a failed request to the next pass, without retrying in a loop", async () => {
    const state = stateWith(urls(2));
    const fetch = vi
      .fn<(urls: readonly string[]) => Promise<PreviewsResponse>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        previews: { [url(1)]: preview("1"), [url(2)]: preview("2") },
      });
    const store = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const loader = new PreviewLoader(
      { state: () => state, fetch, store, country: () => COUNTRY },
      { maxAge: MAX_AGE, now: () => NOW },
    );
    await loader.load();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(store).not.toHaveBeenCalled();
    await loader.load();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(store).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("asks for nothing when nothing needs a preview", async () => {
    const { loader, fetch } = setup(stateWith(["Just text"]));
    await loader.load();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("counts a URL as waiting while queued or in a request, and not once answered or failed", async () => {
    const state = stateWith(urls(3));
    const items = Object.values(state.items);
    const { loader } = setup(
      state,
      (u) => (u === url(2) ? { error: "Gone" } : preview(u)),
      { batchSize: 1, maxParallel: 1 },
    );
    const done = loader.load();
    expect(items.every((item) => loader.isWaiting(item))).toBe(true);
    await done;
    expect(items.some((item) => loader.isWaiting(item))).toBe(false);
  });

  it("counts every Item that shares a waiting URL", async () => {
    const state = stateWith([url(1), url(1)]);
    const items = Object.values(state.items);
    const { loader } = setup(state);
    const done = loader.load();
    expect(items.map((item) => loader.isWaiting(item))).toEqual([true, true]);
    await done;
  });

  it("waits out a request limit, then carries on with nothing failed", async () => {
    vi.useFakeTimers();
    try {
      const { loader, fetch, requests, stored } = setup(
        stateWith(urls(6)),
        undefined,
        { batchSize: 2, maxParallel: 2 },
      );
      const limited = () => Promise.reject(new TooManyRequestsError(3000));
      fetch.mockImplementationOnce(limited).mockImplementationOnce(limited);
      let done = false;
      const loading = loader.load().then(() => (done = true));
      await vi.advanceTimersByTimeAsync(2999);
      // Nothing is sent meanwhile, another pass's requests included.
      void loader.load();
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(done).toBe(false);
      expect(stored.size).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch).toHaveBeenCalledTimes(4);
      await vi.runAllTimersAsync();
      await loading;
      expect(requests.flat().sort()).toEqual(urls(6));
      expect([...stored.keys()].sort()).toEqual(urls(6));
      expect(loader.failureCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops at an ended session, with nothing failed", async () => {
    const { loader, fetch, stored } = setup(stateWith(urls(6)), undefined, {
      batchSize: 2,
      maxParallel: 1,
    });
    fetch.mockImplementationOnce(() => Promise.reject(new SessionEndedError()));
    await loader.load();
    await loader.load();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(stored.size).toBe(0);
    expect(loader.failureCount).toBe(0);
  });

  it("settles when a request limit's answer comes after it stopped", async () => {
    const { loader, fetch } = setup(stateWith(urls(2)), undefined, {
      batchSize: 1,
      maxParallel: 2,
    });
    fetch
      .mockImplementationOnce(() => Promise.reject(new SessionEndedError()))
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve));
        throw new TooManyRequestsError(60_000);
      });
    await loader.load();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("drops what waits out a request limit when stopped", async () => {
    const { loader, fetch } = setup(stateWith(urls(2)));
    fetch.mockImplementationOnce(() =>
      Promise.reject(new TooManyRequestsError(60_000)),
    );
    const loading = loader.load();
    await new Promise((resolve) => setTimeout(resolve));
    loader.stop();
    await loading;
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
