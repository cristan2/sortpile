import { MAX_COMPLETION_TIME_GAMES } from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { fakeIgdb, IGDB_TEST_ENV, type FakeIgdb } from "../test/fake-igdb.ts";
import { FRESH_MS, MetadataCache } from "./cache.ts";
import {
  lookUpCompletionTimes,
  parseCompletionTimesRequest,
  timesKey,
  type CachedTimes,
  type CompletionTimesServices,
} from "./completion-times.ts";
import { PROVIDER_BUSY } from "./previews.ts";
import { createIgdbClient, NO_CREDENTIALS } from "./providers/igdb/client.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "./queue.ts";

const PORTAL_2 = {
  hastily: 16650,
  normally: 37309,
  completely: 97500,
  count: 37,
};
const PORTAL_2_ID = "72";
/** Hearts of Iron IV: only `hastily`. */
const PARTIAL_ID = "15894";
/** A row with a count and no times. */
const NO_TIMES_ID = "293842";
const NO_ROW_ID = "99999999";

const opened: { cache: MetadataCache<CachedTimes>; igdb: FakeIgdb }[] = [];
afterEach(() => {
  for (const { cache, igdb } of opened.splice(0)) {
    cache.close();
    expect(igdb.unanswered, "IGDB requests without a fixture").toEqual([]);
  }
});

function setup(
  options: {
    env?: Record<string, string>;
    queues?: ProviderQueues;
    now?: () => number;
  } = {},
) {
  const igdb = fakeIgdb();
  const cache = new MetadataCache<CachedTimes>({
    path: ":memory:",
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  opened.push({ cache, igdb });
  const services: CompletionTimesServices = {
    timesCache: cache,
    queues: options.queues ?? new ProviderQueues(),
    igdb: createIgdbClient({
      env: options.env ?? IGDB_TEST_ENV,
      fetch: igdb.fetch,
    }),
  };
  return { services, igdb, cache };
}

describe("lookUpCompletionTimes (§12.2)", () => {
  it("gives each game its times in request order, null for none, in one query", async () => {
    const { services, igdb } = setup();
    expect(
      await lookUpCompletionTimes(
        [NO_ROW_ID, PORTAL_2_ID, NO_TIMES_ID, PARTIAL_ID, PORTAL_2_ID],
        services,
      ),
    ).toEqual([null, PORTAL_2, null, { hastily: 320400, count: 1 }, PORTAL_2]);
    expect(igdb.queries).toEqual([
      "game_time_to_beats: fields game_id,hastily,normally,completely,count; where game_id = (99999999,72,293842,15894); limit 500;",
    ]);
  });

  it("answers from the cache for 7 days, none included, and asks only for the rest", async () => {
    let now = 0;
    const { services, igdb, cache } = setup({ now: () => now });
    await lookUpCompletionTimes([PORTAL_2_ID, NO_ROW_ID], services);
    expect(cache.get(timesKey(NO_ROW_ID))).toEqual({ ok: true, preview: null });
    now = FRESH_MS - 1;
    expect(
      await lookUpCompletionTimes(
        [PORTAL_2_ID, NO_ROW_ID, PARTIAL_ID],
        services,
      ),
    ).toEqual([PORTAL_2, null, { hastily: 320400, count: 1 }]);
    expect(igdb.queries).toHaveLength(2);
    expect(igdb.queries[1]).toContain("game_id = (15894)");
    now = FRESH_MS;
    await lookUpCompletionTimes([PORTAL_2_ID], services);
    expect(igdb.queries).toHaveLength(3);
  });

  it("shares one lookup between requests under way together", async () => {
    const { services, igdb } = setup();
    await Promise.all([
      lookUpCompletionTimes([PORTAL_2_ID], services),
      lookUpCompletionTimes([PORTAL_2_ID], services),
    ]);
    expect(igdb.queries).toHaveLength(1);
  });

  it("asks nothing when no game is given", async () => {
    const { services, igdb } = setup();
    expect(await lookUpCompletionTimes([], services)).toEqual([]);
    expect(igdb.sent).toEqual([]);
  });

  it("answers retryLater, uncached, without the Twitch keys", async () => {
    const { services, igdb, cache } = setup({ env: {} });
    expect(await lookUpCompletionTimes([PORTAL_2_ID], services)).toEqual([
      { error: NO_CREDENTIALS, retryLater: true },
    ]);
    expect(igdb.sent).toEqual([]);
    expect(cache.get(timesKey(PORTAL_2_ID))).toBeUndefined();
  });

  it("answers retryLater, uncached, when IGDB fails", async () => {
    const { services, igdb, cache } = setup();
    igdb.override = () => new Response("[]", { status: 503 });
    expect(await lookUpCompletionTimes([PORTAL_2_ID], services)).toEqual([
      { error: "IGDB answered HTTP 503. Ask again later", retryLater: true },
    ]);
    expect(cache.get(timesKey(PORTAL_2_ID))).toBeUndefined();
  });

  it("goes through the igdb queue, answering retryLater when it is full", async () => {
    const { services, igdb } = setup({
      queues: new ProviderQueues({
        ...PROVIDER_LIMITS,
        igdb: { concurrency: 1, minIntervalMs: 0, maxWaiting: 0 },
      }),
    });
    expect(await lookUpCompletionTimes([PORTAL_2_ID], services)).toEqual([
      { error: PROVIDER_BUSY, retryLater: true },
    ]);
    expect(igdb.queries).toEqual([]);
  });

  it("leaves out a figure that isn't a time", async () => {
    const { services, igdb } = setup();
    igdb.override = () =>
      Response.json([
        { game_id: 72, hastily: 0, normally: "x", completely: 9 },
      ]);
    expect(await lookUpCompletionTimes([PORTAL_2_ID], services)).toEqual([
      { completely: 9 },
    ]);
  });
});

describe("parseCompletionTimesRequest", () => {
  it("takes the most games allowed and refuses one more", () => {
    const gameIds = Array.from({ length: MAX_COMPLETION_TIME_GAMES }, (_, i) =>
      String(i + 1),
    );
    expect(parseCompletionTimesRequest({ gameIds })).toEqual({ gameIds });
    expect(
      parseCompletionTimesRequest({ gameIds: [...gameIds, "1"] }),
    ).toHaveProperty("error");
  });

  it.each([
    [undefined],
    [{}],
    [{ gameIds: "72" }],
    [{ gameIds: [72] }],
    [{ gameIds: ["072"] }],
    [{ gameIds: [""] }],
    [{ gameIds: ["72) | id != (0"] }],
    [{ gameIds: ["1".repeat(11)] }],
  ])("refuses %j", (body) => {
    expect(parseCompletionTimesRequest(body)).toHaveProperty("error");
  });
});
