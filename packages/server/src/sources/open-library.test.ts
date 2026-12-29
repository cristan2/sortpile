// The Open Library reading log Source (SPEC §6, §12.2), on K1's recorded answers with made-up entries.
import {
  OPEN_LIBRARY_SHELF_PATH,
  type ApiErrorResponse,
  type OpenLibraryShelfResponse,
} from "@sortpile/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLibraryFixture } from "../../test/fake-open-library.ts";
import { offlineLookups } from "../../test/offline-lookups.ts";
import { createApp } from "../app.ts";
import { MetadataCache } from "../cache.ts";
import { USER_AGENT } from "../net/safe-fetch.ts";
import { createIgdbClient } from "../providers/igdb/client.ts";
import { createOpenLibraryClient } from "../providers/openlibrary/client.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "../queue.ts";
import { SourceError } from "./errors.ts";
import { createGogSources } from "./gog.ts";
import { createLetterboxdSources } from "./letterboxd.ts";
import {
  createOpenLibrarySources,
  MAX_OPEN_LIBRARY_SHELF_PAGES,
  OPEN_LIBRARY_SHELF_PAGE_SIZE,
} from "./open-library.ts";
import { createSteamSources } from "./steam.ts";

const USER = "book-fan";
const SHELF = "want-to-read";

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Answer = (page: number) => Response;

function setup(answer: Answer) {
  const calls: { url: URL; userAgent: string | null; at: number }[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({
      url,
      userAgent: new Headers(init?.headers).get("user-agent"),
      at: Date.now(),
    });
    return answer(Number(url.searchParams.get("page")));
  };
  const sources = createOpenLibrarySources({
    client: createOpenLibraryClient({
      queues: new ProviderQueues(),
      fetch: fetchFn,
    }),
  });
  return { sources, calls };
}

/** What `work` gives, the queue's intervals let pass. */
async function settled<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const finished = work.finally(() => (done = true));
  finished.catch(() => undefined);
  while (!done)
    await vi.advanceTimersByTimeAsync(
      PROVIDER_LIMITS.openlibrary.minIntervalMs,
    );
  return finished;
}

async function failure(work: Promise<unknown>): Promise<SourceError> {
  const error = await settled(work).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SourceError);
  return error as SourceError;
}

const recorded = (name: string, status = 200) =>
  Response.json(openLibraryFixture(name), { status });

const entry = (id: number) => ({
  work: { key: `/works/OL${id}W`, title: `Book ${id}` },
  logged_date: "2026/01/05, 09:30:00",
});

/** One page of a shelf that holds the works `ids`, as Open Library cuts it. */
function pageOf(ids: readonly number[], page: number): Response {
  const start = (page - 1) * OPEN_LIBRARY_SHELF_PAGE_SIZE;
  return Response.json({
    page,
    numFound: ids.length,
    reading_log_entries: ids
      .slice(start, start + OPEN_LIBRARY_SHELF_PAGE_SIZE)
      .map(entry),
  });
}

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

describe("a shelf", () => {
  it("gives its books in the log's order, with what the log says of each", async () => {
    const { sources, calls } = setup(() => recorded("reading-log.json"));
    expect(
      await settled(
        sources.shelf(`https://openlibrary.org/people/${USER}/books`, SHELF),
      ),
    ).toEqual({
      items: [
        {
          workId: "OL893414W",
          title: "Dune",
          authors: ["Frank Herbert"],
          year: 1965,
          imageUrl:
            "https://covers.openlibrary.org/b/id/11481354-M.jpg?default=false",
          loggedAt: Date.UTC(2026, 2, 2, 10),
        },
        expect.objectContaining({ workId: "OL103123W" }),
      ],
    });
    expect(calls.map(({ url }) => url.href)).toEqual([
      `https://openlibrary.org/people/${USER}/books/${SHELF}.json?page=1`,
    ]);
    expect(calls[0]?.userAgent).toBe(USER_AGENT);
  });

  it("is read whole when it is longer than a page, no faster than the queue's limit", async () => {
    const ids = upTo(2 * OPEN_LIBRARY_SHELF_PAGE_SIZE + 5);
    const { sources, calls } = setup((page) => pageOf(ids, page));
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items.map((book) => book.workId)).toEqual(
      ids.map((id) => `OL${id}W`),
    );
    expect(answer).not.toHaveProperty("total");
    expect(calls).toHaveLength(3);
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(
      PROVIDER_LIMITS.openlibrary.minIntervalMs,
    );
  });

  it("asks for no page past the last when it fills its pages exactly", async () => {
    const { sources, calls } = setup((page) =>
      pageOf(upTo(OPEN_LIBRARY_SHELF_PAGE_SIZE), page),
    );
    await settled(sources.shelf(USER, SHELF));
    expect(calls).toHaveLength(1);
  });

  it("gives no books, and no error, when it is empty", async () => {
    const { sources } = setup((page) => pageOf([], page));
    expect(await settled(sources.shelf(USER, SHELF))).toEqual({ items: [] });
  });

  it("leaves out an entry that names no work, and says a book is missing", async () => {
    const { sources } = setup(() =>
      Response.json({
        numFound: 3,
        reading_log_entries: [{ work: null }, null, entry(7)],
      }),
    );
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items).toMatchObject([{ workId: "OL7W" }]);
    expect(answer.total).toBe(3);
  });
});

describe("a shelf that doesn't come whole", () => {
  const ids = upTo(250);

  it.each<[string, () => Response, number]>([
    ["fails", () => new Response("", { status: 500 }), 100],
    ["is busy", () => new Response("", { status: 503 }), 100],
    ["has another shape", () => Response.json({ entries: [] }), 100],
    [
      "is empty",
      () => Response.json({ numFound: 250, reading_log_entries: [] }),
      100,
    ],
    ["repeats page 1", () => pageOf(ids, 1), 150],
    [
      "comes short",
      () =>
        Response.json({
          numFound: 250,
          reading_log_entries: ids.slice(100, 160).map(entry),
        }),
      210,
    ],
  ])("says how many it holds when page 2 %s", async (_, second, came) => {
    const { sources } = setup((page) =>
      page === 2 ? second() : pageOf(ids, page),
    );
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items).toHaveLength(came);
    expect(answer.total).toBe(250);
  });

  it("says so when its only page comes short", async () => {
    const { sources } = setup(() =>
      Response.json({ numFound: 90, reading_log_entries: [entry(1)] }),
    );
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items).toHaveLength(1);
    expect(answer.total).toBe(90);
  });

  it("says so when a book left the shelf meanwhile, which hides another", async () => {
    const { sources } = setup((page) =>
      pageOf(page === 1 ? ids : ids.slice(1), page),
    );
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items.map((b) => b.workId)).not.toContain("OL101W");
    expect(answer.total).toBe(250);
  });

  it("reads one page more when a book logged meanwhile moves the last one there", async () => {
    const full = upTo(200);
    const { sources, calls } = setup((page) =>
      pageOf(page === 1 ? full : [999, ...full], page),
    );
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(answer.items).toHaveLength(200);
    expect(answer).not.toHaveProperty("total");
    expect(calls).toHaveLength(3);
  });

  it("stops at the most pages read", async () => {
    const many = upTo(
      MAX_OPEN_LIBRARY_SHELF_PAGES * OPEN_LIBRARY_SHELF_PAGE_SIZE + 1,
    );
    const { sources, calls } = setup((page) => pageOf(many, page));
    const answer = await settled(sources.shelf(USER, SHELF));
    expect(calls).toHaveLength(MAX_OPEN_LIBRARY_SHELF_PAGES);
    expect(answer.total).toBe(many.length);
  });
});

describe("a shelf that can't be read", () => {
  it("tells a private log, an unknown user and a passing failure apart", async () => {
    const of = (answer: Answer) =>
      failure(setup(answer).sources.shelf(USER, SHELF));
    const priv = await of(() => recorded("reading-log-private.json", 403));
    expect(priv).toMatchObject({ status: 404 });
    expect(priv.message).toMatch(/is private/);
    const unknown = await of(() =>
      recorded("reading-log-unknown-user.json", 404),
    );
    expect(unknown).toMatchObject({ status: 404 });
    expect(unknown.message).toMatch(/no user called "book-fan"/);
    expect(await of(() => new Response("", { status: 503 }))).toMatchObject({
      status: 502,
      message: expect.stringContaining("busy") as string,
    });
  });

  it("is never taken for an empty one", async () => {
    for (const body of [
      {},
      { numFound: 0 },
      { numFound: 3, reading_log_entries: [] },
      { numFound: 1, reading_log_entries: [{ work: {} }] },
    ])
      expect(
        await failure(
          setup(() => Response.json(body)).sources.shelf(USER, SHELF),
        ),
      ).toMatchObject({ status: 502 });
  });

  it("asks nothing for a bad username or shelf", async () => {
    const { sources, calls } = setup(() => recorded("reading-log.json"));
    for (const [user, shelf] of [
      ["", SHELF],
      ["../x", SHELF],
      [USER, "loans"],
    ] as const)
      expect(await failure(sources.shelf(user, shelf))).toMatchObject({
        status: 400,
      });
    expect(calls).toEqual([]);
  });
});

describe("the shelf endpoint", () => {
  it("answers from no cache, keeps nothing and logs nothing", async () => {
    vi.useRealTimers();
    const logs = (["log", "warn", "error"] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const cache = new MetadataCache<never>({ path: ":memory:" });
    const matchCache = new MetadataCache<never>({ path: ":memory:" });
    const timesCache = new MetadataCache<never>({ path: ":memory:" });
    const offline = () => Promise.reject(new Error("offline"));
    const stored = vi.spyOn(MetadataCache.prototype, "getOrFetch");
    const app = createApp(
      {
        cache,
        matchCache,
        timesCache,
        queues: new ProviderQueues(),
        providers: [],
        steam: createSteamSources({ fetch: offline, env: {} }),
        letterboxd: createLetterboxdSources({ fetch: offline }),
        gog: createGogSources({ fetch: offline }),
        igdb: createIgdbClient({ env: {} }),
        tmdb: createTmdbClient({ env: {}, fetch: offline }),
        ...offlineLookups,
        openLibrary: setup(() => recorded("reading-log.json")).sources,
      },
      // Any folder that exists: the server logs an error when the web app isn't built.
      { webDist: import.meta.dirname },
    );
    const answer = await app.request(
      `${OPEN_LIBRARY_SHELF_PATH}?user=${USER}&shelf=${SHELF}`,
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(
      ((await answer.json()) as OpenLibraryShelfResponse).items,
    ).toHaveLength(2);
    const missing = await app.request(OPEN_LIBRARY_SHELF_PATH);
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as ApiErrorResponse).error).toMatch(/Enter/);
    expect(stored).not.toHaveBeenCalled();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
    for (const each of [cache, matchCache, timesCache]) each.close();
  });
});
