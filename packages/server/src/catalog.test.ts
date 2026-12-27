import { readFileSync } from "node:fs";
import {
  CATALOG_MATCH_PATH,
  MAX_CATALOG_QUERIES,
  igdbGameUrl,
  MAX_IMDB_ID_DIGITS,
  MAX_STEAM_APP_ID_DIGITS,
  normalizeUrl,
  tmdbMovieUrl,
  type CatalogMatchResponse,
  type CatalogQuery,
  type FetchedPreview,
} from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, MAX_CATALOG_BODY_BYTES } from "./app.ts";
import { MetadataCache } from "./cache.ts";
import {
  matchCatalog,
  matchKey,
  MAX_MATCH_MISSES_PER_REQUEST,
  parseCatalogMatchRequest,
  TOO_MANY_MATCH_MISSES,
  type CachedMatch,
  type CatalogServices,
} from "./catalog.ts";
import {
  createTmdbClient,
  NO_TOKEN,
  TOKEN_REFUSED,
} from "./providers/tmdb/client.ts";
import { PROVIDER_BUSY } from "./previews.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "./queue.ts";
import { createIgdbClient, NO_CREDENTIALS } from "./providers/igdb/client.ts";
import { fakeIgdb, IGDB_TEST_ENV, type FakeIgdb } from "../test/fake-igdb.ts";
import { createShortLinks } from "./providers/letterboxd/short-links.ts";
import { createWikidataClient } from "./providers/wikidata/client.ts";
import { offlineLookups } from "../test/offline-lookups.ts";
import { createLetterboxdSources } from "./sources/letterboxd.ts";
import { createGogSources } from "./sources/gog.ts";
import { createSteamSources } from "./sources/steam.ts";

const TOKEN = "test-token-not-real";
const FIXTURES = new URL("../test/fixtures/tmdb/", import.meta.url);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8"));
}

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** F1's recorded searches, by the query and year each was recorded with (docs/measurements/F1.md §6). */
const SEARCHES: Readonly<Record<string, string>> = {
  "Little Women|2019": "search-little-women-2019.json",
  "Sortpile Test Reel|2026": "search-sortpile-test-reel-2026.json",
  "Halloween|2018": "search-halloween-2018.json",
  "Arrival|2016": "search-arrival-2016.json",
  "the matrix|1999": "search-the-matrix-1999.json",
  "Mission: Impossible – Dead Reckoning Part One|2023":
    "search-mission-impossible-dead-reckoning-part-one-2023.json",
  "Leon: The Professional|1994": "search-leon-the-professional-1994.json",
  "Borat|2006": "search-borat-2006.json",
};

interface FakeTmdb {
  readonly fetch: typeof fetch;
  readonly calls: URL[];
  readonly authorizations: (string | null)[];
}

/**
 * Requests that had no fixture. The client turns a throwing `fetch` into "TMDB didn't answer", which a
 * test expecting `retryLater` would accept, so each test checks this list is empty when it ends.
 */
const unanswered: string[] = [];

/**
 * Replays the fixtures: `/3/search/movie` answers the recorded search for its `query` and `year`, and
 * `/3/find/{id}` answers `find-<id>.json`. Anything else fails the test. Any other bearer token than
 * `TOKEN` gets TMDB's 401. `override` replaces every answer.
 */
function fakeTmdb(override?: () => Response | Promise<Response>): FakeTmdb {
  const tmdb: FakeTmdb = {
    calls: [],
    authorizations: [],
    fetch: (input, init) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      const authorization = new Headers(init?.headers).get("authorization");
      tmdb.calls.push(url);
      tmdb.authorizations.push(authorization);
      if (override) return Promise.resolve(override());
      if (authorization !== `Bearer ${TOKEN}`) {
        return Promise.resolve(answer(fixture("movie-unauthorized.json"), 401));
      }
      if (url.pathname === "/3/search/movie") {
        const name =
          SEARCHES[
            `${url.searchParams.get("query")}|${url.searchParams.get("year")}`
          ];
        if (name === undefined) return noFixture(url);
        return Promise.resolve(answer(fixture(name)));
      }
      const id = /^\/3\/find\/(tt\d+)$/.exec(url.pathname)?.[1];
      if (id === undefined) return noFixture(url);
      return Promise.resolve(answer(fixture(`find-${id}.json`)));
    },
  };
  return tmdb;
}

function noFixture(url: URL): Promise<Response> {
  unanswered.push(url.href);
  return Promise.reject(new Error(`No fixture for ${url.href}`));
}

const caches: MetadataCache<CachedMatch>[] = [];
afterEach(() => {
  for (const cache of caches.splice(0)) cache.close();
  expect(unanswered.splice(0), "requests without a fixture").toEqual([]);
});

function services(
  tmdb: FakeTmdb,
  env: Record<string, string> = { TMDB_TOKEN: TOKEN },
  queues = new ProviderQueues(),
  igdb: FakeIgdb = fakeIgdb(),
): CatalogServices {
  const matchCache = new MetadataCache<CachedMatch>({ path: ":memory:" });
  caches.push(matchCache);
  igdbFakes.push(igdb);
  const cache = new MetadataCache<FetchedPreview>({ path: ":memory:" });
  caches.push(cache as MetadataCache<never>);
  return {
    cache,
    matchCache,
    queues,
    ...offlineLookups,
    tmdb: createTmdbClient({ env, fetch: tmdb.fetch }),
    igdb: createIgdbClient({ env, fetch: igdb.fetch }),
  };
}

const igdbFakes: FakeIgdb[] = [];
afterEach(() => {
  for (const fake of igdbFakes.splice(0))
    expect(fake.unanswered, "IGDB requests without a fixture").toEqual([]);
});

/** Services whose environment holds the Twitch keys as well as TMDB's token. */
function igdbServices(
  igdb: FakeIgdb = fakeIgdb(),
  queues = new ProviderQueues(),
) {
  return services(
    fakeTmdb(),
    { TMDB_TOKEN: TOKEN, ...IGDB_TEST_ENV },
    queues,
    igdb,
  );
}

function igdbEntry(id: number, slug: string) {
  return { catalog: "igdb", id: String(id), url: igdbGameUrl(slug) };
}

function app(s: CatalogServices) {
  const cache = new MetadataCache<CachedMatch>({ path: ":memory:" });
  caches.push(cache);
  return createApp({
    ...offlineLookups,
    ...s,
    cache: cache as MetadataCache<never>,
    timesCache: cache as MetadataCache<never>,
    providers: [],
    steam: createSteamSources({
      fetch: () => Promise.reject(new Error("offline")),
      env: {},
    }),
    letterboxd: createLetterboxdSources({
      fetch: () => Promise.reject(new Error("offline")),
    }),
    gog: createGogSources({
      fetch: () => Promise.reject(new Error("offline")),
    }),
  });
}

async function post(s: CatalogServices, body: unknown) {
  return app(s).request(CATALOG_MATCH_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function match(s: CatalogServices, queries: CatalogQuery[]) {
  const res = await post(s, { queries });
  expect(res.status).toBe(200);
  return ((await res.json()) as CatalogMatchResponse).matches;
}

function tmdbEntry(id: number) {
  return { catalog: "tmdb", id: String(id), url: tmdbMovieUrl(id) };
}

describe("parseCatalogMatchRequest", () => {
  it("accepts titles with years, IMDb ids and Steam appids", () => {
    const queries = [
      { title: "Arrival", year: 2016 },
      { imdbId: "tt0816692" },
      { steamAppId: "620" },
      { steamAppId: "9".repeat(MAX_STEAM_APP_ID_DIGITS) },
      { gogProductId: "1" },
      { gogProductId: "2093619782" },
    ];
    expect(parseCatalogMatchRequest({ queries })).toEqual({ queries });
  });

  it.each([
    [null],
    [{}],
    [{ queries: "Arrival" }],
    [{ queries: [null] }],
    [{ queries: [{ title: "Arrival" }] }],
    [{ queries: [{ title: "Arrival", year: "2016" }] }],
    [{ queries: [{ title: "Arrival", year: 2016.5 }] }],
    [{ queries: [{ title: "  ", year: 2016 }] }],
    [{ queries: [{ title: "x".repeat(501), year: 2016 }] }],
    [{ queries: [{ title: "Arrival", year: 0 }] }],
    [{ queries: [{ title: "Arrival", year: 10000 }] }],
    [{ queries: [{ imdbId: "0816692" }] }],
    [{ queries: [{ imdbId: `tt${"1".repeat(MAX_IMDB_ID_DIGITS + 1)}` }] }],
    [{ queries: [{ imdbId: "tt0816692", title: "Interstellar", year: 2014 }] }],
    [{ queries: [{ steamAppId: 620 }] }],
    [{ queries: [{ steamAppId: "0620" }] }],
    [{ queries: [{ steamAppId: "620a" }] }],
    [{ queries: [{ steamAppId: "" }] }],
    [{ queries: [{ steamAppId: "1".repeat(MAX_STEAM_APP_ID_DIGITS + 1) }] }],
    [{ queries: [{ steamAppId: "620", imdbId: "tt0816692" }] }],
    [{ queries: [{ gogProductId: 1207658924 }] }],
    [{ queries: [{ gogProductId: "limbo" }] }],
    [{ queries: [{ gogProductId: "01" }] }],
    [{ queries: [{ gogProductId: "1", steamAppId: "620" }] }],
  ])("refuses %j", (body) => {
    expect(parseCatalogMatchRequest(body)).toHaveProperty("error");
  });

  it("trims a title, and accepts the longest IMDb id", () => {
    const imdbId = `tt${"1".repeat(MAX_IMDB_ID_DIGITS)}`;
    expect(
      parseCatalogMatchRequest({
        queries: [{ title: "  Arrival	", year: 2016 }, { imdbId }],
      }),
    ).toEqual({ queries: [{ title: "Arrival", year: 2016 }, { imdbId }] });
  });

  it(`refuses more than ${MAX_CATALOG_QUERIES} queries`, () => {
    const queries = Array.from({ length: MAX_CATALOG_QUERIES + 1 }, () => ({
      imdbId: "tt0816692",
    }));
    expect(parseCatalogMatchRequest({ queries })).toEqual({
      error: `At most ${MAX_CATALOG_QUERIES} queries per request`,
    });
    expect(
      parseCatalogMatchRequest({ queries: queries.slice(1) }),
    ).not.toHaveProperty("error");
  });
});

describe("matchKey", () => {
  it("keys a title by its compared form and year, and an IMDb id lower-case", () => {
    expect(
      matchKey({
        title: "Mission: Impossible – Dead Reckoning Part One",
        year: 2023,
      }),
    ).toBe(
      "match:tmdb:title:mission: impossible - dead reckoning part one:2023",
    );
    expect(matchKey({ title: "THE MATRIX", year: 1999 })).toBe(
      matchKey({ title: "the matrix", year: 1999 }),
    );
    expect(matchKey({ title: "Léon", year: 1994 })).toBe(
      "match:tmdb:title:léon:1994",
    );
    expect(matchKey({ imdbId: "TT0816692" })).toBe("match:tmdb:imdb:tt0816692");
    expect(matchKey({ steamAppId: "620" })).toBe("match:igdb:steam:620");
  });

  it("never equals a §5.2 key", () => {
    // The only URLs a key could be mistaken for are generic ones; their keys start with `url:`.
    expect(normalizeUrl("match:tmdb:imdb:tt0816692")).toBeUndefined();
    for (const key of [
      matchKey({ title: "The Matrix", year: 1999 }),
      matchKey({ imdbId: "tt0133093" }),
      matchKey({ steamAppId: "620" }),
    ]) {
      expect(key).toMatch(/^match:/);
      expect(key).not.toMatch(/^(url|steam|gog|letterboxd|tmdb|igdb):/);
    }
  });
});

describe(`POST ${CATALOG_MATCH_PATH}`, () => {
  it("matches a title and year with exactly one result of that title", async () => {
    const tmdb = fakeTmdb();
    expect(
      await match(services(tmdb), [{ title: "Little Women", year: 2019 }]),
    ).toEqual([tmdbEntry(331482)]);
  });

  it("asks /search/movie with the title as given and the year, with the token as a bearer token", async () => {
    const tmdb = fakeTmdb();
    await match(services(tmdb), [{ title: "Little Women", year: 2019 }]);
    const [call] = tmdb.calls;
    expect(call?.origin + (call?.pathname ?? "")).toBe(
      "https://api.themoviedb.org/3/search/movie",
    );
    expect(call?.searchParams.get("query")).toBe("Little Women");
    expect(call?.searchParams.get("year")).toBe("2019");
    expect(call?.searchParams.get("include_adult")).toBe("false");
    expect(tmdb.authorizations).toEqual([`Bearer ${TOKEN}`]);
    expect(call?.href).not.toContain(TOKEN);
  });

  it("answers null when there are no results", async () => {
    expect(
      await match(services(fakeTmdb()), [
        { title: "Sortpile Test Reel", year: 2026 },
      ]),
    ).toEqual([null]);
  });

  it("answers null when several results have the title, without a year or popularity tiebreak", async () => {
    expect(
      await match(services(fakeTmdb()), [
        { title: "Halloween", year: 2018 },
        { title: "Arrival", year: 2016 },
      ]),
    ).toEqual([null, null]);
  });

  it("matches a title that differs only in case", async () => {
    expect(
      await match(services(fakeTmdb()), [{ title: "the matrix", year: 1999 }]),
    ).toEqual([tmdbEntry(603)]);
  });

  it("matches an en dash against TMDB's hyphen", async () => {
    expect(
      await match(services(fakeTmdb()), [
        {
          title: "Mission: Impossible – Dead Reckoning Part One",
          year: 2023,
        },
      ]),
    ).toEqual([tmdbEntry(575264)]);
  });

  it("answers null for a title that differs in a diacritic or in its words", async () => {
    expect(
      await match(services(fakeTmdb()), [
        { title: "Leon: The Professional", year: 1994 },
        { title: "Borat", year: 2006 },
      ]),
    ).toEqual([null, null]);
  });

  it("matches an IMDb id of a film through /find", async () => {
    const tmdb = fakeTmdb();
    expect(await match(services(tmdb), [{ imdbId: "tt0816692" }])).toEqual([
      tmdbEntry(157336),
    ]);
    expect(tmdb.calls[0]?.pathname).toBe("/3/find/tt0816692");
    expect(tmdb.calls[0]?.searchParams.get("external_source")).toBe("imdb_id");
  });

  it("answers null for an IMDb id of a TV series", async () => {
    expect(
      await match(services(fakeTmdb()), [{ imdbId: "tt0903747" }]),
    ).toEqual([null]);
  });

  it("answers in request order, asking TMDB once per key", async () => {
    const tmdb = fakeTmdb();
    expect(
      await match(services(tmdb), [
        { imdbId: "tt0903747" },
        { title: "the matrix", year: 1999 },
        { imdbId: "TT0816692" },
        { title: "The Matrix", year: 1999 },
        { imdbId: "tt0816692" },
      ]),
    ).toEqual([
      null,
      tmdbEntry(603),
      tmdbEntry(157336),
      tmdbEntry(603),
      tmdbEntry(157336),
    ]);
    expect(tmdb.calls).toHaveLength(3);
  });

  it("answers from the cache, a no-match included, without asking TMDB again", async () => {
    const tmdb = fakeTmdb();
    const s = services(tmdb);
    const queries = [
      { title: "the matrix", year: 1999 },
      { title: "Borat", year: 2006 },
    ];
    const first = await match(s, queries);
    expect(await match(s, queries)).toEqual(first);
    expect(tmdb.calls).toHaveLength(2);
    expect(s.matchCache.get("match:tmdb:title:the matrix:1999")).toEqual({
      ok: true,
      preview: tmdbEntry(603),
    });
    expect(s.matchCache.get("match:tmdb:title:borat:2006")).toEqual({
      ok: true,
      preview: null,
    });
  });

  it("caches a 404 from TMDB as no match", async () => {
    const tmdb = fakeTmdb(() => answer(fixture("movie-not-found.json"), 404));
    const s = services(tmdb);
    expect(await match(s, [{ imdbId: "tt0816692" }])).toEqual([null]);
    expect(await match(s, [{ imdbId: "tt0816692" }])).toEqual([null]);
    expect(tmdb.calls).toHaveLength(1);
    expect(s.matchCache.get("match:tmdb:imdb:tt0816692")).toEqual({
      ok: true,
      preview: null,
    });
  });

  it("searches a padded title trimmed, under the trimmed title's key", async () => {
    const tmdb = fakeTmdb();
    const s = services(tmdb);
    expect(await match(s, [{ title: " the matrix ", year: 1999 }])).toEqual([
      tmdbEntry(603),
    ]);
    expect(tmdb.calls[0]?.searchParams.get("query")).toBe("the matrix");
  });

  it("coalesces concurrent lookups of one key", async () => {
    const tmdb = fakeTmdb();
    const s = services(tmdb);
    const [a, b] = await Promise.all([
      matchCatalog([{ imdbId: "tt0816692" }], s),
      matchCatalog([{ imdbId: "tt0816692" }], s),
    ]);
    expect(a).toEqual([tmdbEntry(157336)]);
    expect(b).toEqual(a);
    expect(tmdb.calls).toHaveLength(1);
  });

  it("answers retryLater without a token, asks nothing and caches nothing", async () => {
    const tmdb = fakeTmdb();
    const s = services(tmdb, {});
    expect(await match(s, [{ title: "the matrix", year: 1999 }])).toEqual([
      { error: NO_TOKEN, retryLater: true },
    ]);
    expect(tmdb.calls).toHaveLength(0);
    expect(
      s.matchCache.get("match:tmdb:title:the matrix:1999"),
    ).toBeUndefined();
  });

  it("answers retryLater, uncached, when TMDB refuses the token", async () => {
    const s = services(fakeTmdb(), { TMDB_TOKEN: "wrong" });
    expect(await match(s, [{ imdbId: "tt0816692" }])).toEqual([
      { error: TOKEN_REFUSED, retryLater: true },
    ]);
    expect(s.matchCache.get("match:tmdb:imdb:tt0816692")).toBeUndefined();
  });

  it("answers retryLater, uncached and without the token, when TMDB is down or garbled", async () => {
    const failures: (() => Response | Promise<Response>)[] = [
      () => new Response("", { status: 503 }),
      () => new Response("<html>", { status: 200 }),
      () => answer({ status_code: 7 }),
      () => answer({ results: [{ title: "The Matrix" }] }),
      () => Promise.reject(new Error(`network down for Bearer ${TOKEN}`)),
    ];
    for (const failure of failures) {
      const s = services(fakeTmdb(failure));
      const [result] = await match(s, [{ title: "The Matrix", year: 1999 }]);
      expect(result).toMatchObject({ retryLater: true });
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(
        s.matchCache.get("match:tmdb:title:the matrix:1999"),
      ).toBeUndefined();
    }
  });

  it(`looks up at most ${MAX_MATCH_MISSES_PER_REQUEST} new keys per request`, async () => {
    const tmdb = fakeTmdb(() => answer({ movie_results: [] }));
    const queries = Array.from(
      { length: MAX_MATCH_MISSES_PER_REQUEST + 1 },
      (_, i) => ({ imdbId: `tt${String(i).padStart(7, "0")}` }),
    );
    // No interval between starts, so the test needn't wait 50 ms per lookup.
    const queues = new ProviderQueues({
      ...PROVIDER_LIMITS,
      tmdb: { concurrency: 20, minIntervalMs: 0 },
    });
    const matches = await match(
      services(tmdb, { TMDB_TOKEN: TOKEN }, queues),
      queries,
    );
    expect(matches.slice(0, -1).every((m) => m === null)).toBe(true);
    expect(matches.at(-1)).toEqual({
      error: TOO_MANY_MATCH_MISSES,
      retryLater: true,
    });
    expect(tmdb.calls).toHaveLength(MAX_MATCH_MISSES_PER_REQUEST);
  });

  it("refuses a body that isn't JSON or isn't queries, with a 400", async () => {
    const s = services(fakeTmdb());
    for (const body of ["{", JSON.stringify({ urls: [] })]) {
      const res = await post(s, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toHaveProperty("error");
    }
  });

  it("refuses a body over its limit with a 413", async () => {
    const res = await post(
      services(fakeTmdb()),
      `{"queries":[],"pad":"${"x".repeat(MAX_CATALOG_BODY_BYTES)}"}`,
    );
    expect(res.status).toBe(413);
  });
});

describe(`POST ${CATALOG_MATCH_PATH} with GOG product ids`, () => {
  it("matches each product id through external_games with source 5, beside Steam's own query", async () => {
    const igdb = fakeIgdb();
    // No GOG answer is recorded: these rows have the shape G1 §5 measured, `uid` the product id.
    igdb.override = () =>
      Response.json([
        {
          id: 1,
          game: { id: 1877, slug: "cyberpunk-2077" },
          uid: "2093619782",
        },
        { id: 2, game: { id: 72, slug: "portal-2" }, uid: "620" },
      ]);
    expect(
      await match(igdbServices(igdb), [
        { gogProductId: "2093619782" },
        { steamAppId: "620" },
        { gogProductId: "1988363275" },
      ]),
    ).toEqual([
      igdbEntry(1877, "cyberpunk-2077"),
      igdbEntry(72, "portal-2"),
      null,
    ]);
    expect(igdb.queries.sort()).toEqual([
      'external_games: fields game.slug,uid; where external_game_source = 1 & uid = ("620"); limit 500;',
      'external_games: fields game.slug,uid; where external_game_source = 5 & uid = ("2093619782","1988363275"); limit 500;',
    ]);
  });

  it("keys a product id apart from an appid with the same digits", () => {
    expect(matchKey({ gogProductId: "620" })).toBe("match:igdb:gog:620");
    expect(matchKey({ gogProductId: "620" })).not.toBe(
      matchKey({ steamAppId: "620" }),
    );
  });
});

describe(`POST ${CATALOG_MATCH_PATH} with Steam appids`, () => {
  it("matches each appid to its IGDB game through external_games, in one query", async () => {
    const igdb = fakeIgdb();
    expect(
      await match(igdbServices(igdb), [
        { steamAppId: "620" },
        { steamAppId: "1145360" },
        { steamAppId: "99999999" },
        { steamAppId: "620" },
      ]),
    ).toEqual([
      igdbEntry(72, "portal-2"),
      igdbEntry(113112, "hades--1"),
      null,
      igdbEntry(72, "portal-2"),
    ]);
    expect(igdb.queries).toEqual([
      'external_games: fields game.slug,uid; where external_game_source = 1 & uid = ("620","1145360","99999999"); limit 500;',
    ]);
  });

  it("answers from the cache, a no-match included, without asking IGDB again", async () => {
    const igdb = fakeIgdb();
    const s = igdbServices(igdb);
    const queries = [{ steamAppId: "413150" }, { steamAppId: "99999999" }];
    const first = await match(s, queries);
    expect(first).toEqual([igdbEntry(17000, "stardew-valley"), null]);
    expect(await match(s, queries)).toEqual(first);
    expect(igdb.queries).toHaveLength(1);
    expect(s.matchCache.get("match:igdb:steam:99999999")).toEqual({
      ok: true,
      preview: null,
    });
  });

  it("answers films and games of one request together", async () => {
    const igdb = fakeIgdb();
    expect(
      await match(igdbServices(igdb), [
        { steamAppId: "1145350" },
        { imdbId: "tt0816692" },
      ]),
    ).toEqual([igdbEntry(228525, "hades-ii"), tmdbEntry(157336)]);
  });

  it("answers null when IGDB names two games for one appid", async () => {
    const igdb = fakeIgdb();
    igdb.override = () =>
      Response.json([
        { id: 1, game: { id: 72, slug: "portal-2" }, uid: "620" },
        { id: 2, game: { id: 73, slug: "portal-2-other" }, uid: "620" },
      ]);
    expect(await match(igdbServices(igdb), [{ steamAppId: "620" }])).toEqual([
      null,
    ]);
  });

  it("answers retryLater without the Twitch keys, asks nothing and caches nothing", async () => {
    const igdb = fakeIgdb();
    const s = services(fakeTmdb(), { TMDB_TOKEN: TOKEN }, undefined, igdb);
    expect(await match(s, [{ steamAppId: "620" }])).toEqual([
      { error: NO_CREDENTIALS, retryLater: true },
    ]);
    expect(igdb.sent).toEqual([]);
    expect(s.matchCache.get("match:igdb:steam:620")).toBeUndefined();
  });

  it("answers retryLater, uncached, when IGDB fails", async () => {
    const igdb = fakeIgdb();
    igdb.override = () => new Response("[]", { status: 503 });
    const s = igdbServices(igdb);
    const [answer] = await match(s, [{ steamAppId: "620" }]);
    expect(answer).toEqual({
      error: "IGDB answered HTTP 503. Ask again later",
      retryLater: true,
    });
    expect(s.matchCache.get("match:igdb:steam:620")).toBeUndefined();
  });

  it("looks the misses up on the igdb queue, answering retryLater when it is full", async () => {
    // A queue that takes no task at all.
    const queues = new ProviderQueues({
      ...PROVIDER_LIMITS,
      igdb: { concurrency: 1, minIntervalMs: 0, maxWaiting: 0 },
    });
    const igdb = fakeIgdb();
    const [answer] = await matchCatalog(
      [{ steamAppId: "620" }],
      igdbServices(igdb, queues),
    );
    expect(answer).toEqual({ error: PROVIDER_BUSY, retryLater: true });
    expect(igdb.queries).toEqual([]);
  });
});

describe(`POST ${CATALOG_MATCH_PATH} with Letterboxd links`, () => {
  const RECORDED = readFileSync(
    new URL("../test/fixtures/wikidata/films-by-slug.json", import.meta.url),
    "utf8",
  );

  /** A fake Wikidata, recorded unless `reply` is given, and a fake boxd.it redirecting by code. */
  function linkServices(
    redirects: Readonly<Record<string, string>> = {},
    reply: () => Response = () => new Response(RECORDED),
    queues = new ProviderQueues(),
  ) {
    const sparql: string[] = [];
    const codes: string[] = [];
    const modes: (string | undefined)[] = [];
    const s: CatalogServices = {
      ...services(fakeTmdb(), {}, queues),
      wikidata: createWikidataClient({
        fetch: (_, init) => {
          sparql.push((init?.body as URLSearchParams).get("query") ?? "");
          return Promise.resolve(reply());
        },
      }),
      shortLinks: createShortLinks({
        fetch: (input, init) => {
          const code = String(input).replace("https://boxd.it/", "");
          codes.push(code);
          modes.push(init?.redirect);
          const location = redirects[code];
          return Promise.resolve(
            location === undefined
              ? new Response(null, { status: 404 })
              : new Response(null, { status: 302, headers: { location } }),
          );
        },
      }),
    };
    return { s, sparql, codes, modes };
  }

  function rows(...pairs: [slug: string, tmdb: string][]): Response {
    return answer({
      results: {
        bindings: pairs.map(([slug, tmdb]) => ({
          slug: { value: slug },
          tmdb: { value: tmdb },
        })),
      },
    });
  }

  it("matches slugs in one Wikidata query, with no TMDB token, and caches them, a miss included", async () => {
    const { s, sparql } = linkServices();
    const queries = [
      { letterboxdSlug: "heat-1995" },
      { letterboxdSlug: "sortpile-no-such-film" },
      { letterboxdSlug: "inception" },
    ];
    const expected = [tmdbEntry(949), null, tmdbEntry(27205)];
    expect(await match(s, queries)).toEqual(expected);
    expect(await match(s, queries)).toEqual(expected);
    expect(sparql).toHaveLength(1);
    expect(sparql[0]).toContain(
      '"heat-1995" "sortpile-no-such-film" "inception"',
    );
  });

  it("reads a short link's slug from its redirect, which it doesn't follow", async () => {
    const { s, sparql, codes, modes } = linkServices({
      "2bg8": "https://letterboxd.com/film/heat-1995/",
      aBc: "https://letterboxd.com/ana/film/heat-1995/2/",
    });
    expect(
      await match(s, [
        { boxdCode: "2bg8" },
        { boxdCode: "aBc" },
        { boxdCode: "gone" },
      ]),
    ).toEqual([tmdbEntry(949), tmdbEntry(949), null]);
    expect(codes).toEqual(["2bg8", "aBc", "gone"]);
    expect(new Set(modes)).toEqual(new Set(["manual"]));
    expect(sparql).toHaveLength(1);
  });

  it.each([
    "https://letterboxd.com/ana/list/best/",
    "https://example.com/film/heat-1995/",
    "https://letterboxd.com/film/a%22b/",
    "not a url",
  ])("gives no match for a short link to %s", async (location) => {
    const { s, sparql } = linkServices({ x: location });
    expect(await match(s, [{ boxdCode: "x" }])).toEqual([null]);
    expect(sparql).toEqual([]);
  });

  it("gives no match for a slug with two TMDB ids, or with a value that isn't one", async () => {
    const { s } = linkServices({}, () =>
      rows(
        ["two", "1"],
        ["two", "2"],
        ["same", "3"],
        ["same", "3"],
        ["odd", "x"],
      ),
    );
    expect(
      await match(s, [
        { letterboxdSlug: "two" },
        { letterboxdSlug: "same" },
        { letterboxdSlug: "odd" },
      ]),
    ).toEqual([null, tmdbEntry(3), null]);
  });

  it.each([
    ["an HTTP error", () => new Response("busy", { status: 429 })],
    ["a body that isn't JSON", () => new Response("<html>")],
    ["JSON without rows", () => answer({})],
  ])("answers retryLater after %s, and asks again", async (_, broken) => {
    let reply = broken;
    const { s } = linkServices({}, () => reply());
    const queries = [{ letterboxdSlug: "heat-1995" }];
    expect(await match(s, queries)).toEqual([
      { error: expect.any(String) as string, retryLater: true },
    ]);
    reply = () => new Response(RECORDED);
    expect(await match(s, queries)).toEqual([tmdbEntry(949)]);
  });

  it("answers retryLater for a short link when boxd.it is offline or refuses", async () => {
    const { s } = linkServices();
    for (const fetch of [
      () => Promise.reject(new Error("offline")),
      () => Promise.resolve(new Response("", { status: 403 })),
    ])
      expect(
        await match({ ...s, shortLinks: createShortLinks({ fetch }) }, [
          { boxdCode: "2bg8" },
        ]),
      ).toEqual([{ error: expect.any(String) as string, retryLater: true }]);
  });

  it("answers retryLater for the short links its queue has no room for", async () => {
    const { s } = linkServices(
      {},
      undefined,
      new ProviderQueues({
        ...PROVIDER_LIMITS,
        letterboxd: { concurrency: 1, minIntervalMs: 0, maxWaiting: 1 },
      }),
    );
    expect(
      await match(s, [{ boxdCode: "a" }, { boxdCode: "b" }, { boxdCode: "c" }]),
    ).toEqual([null, null, { error: PROVIDER_BUSY, retryLater: true }]);
  });

  it.each([
    { letterboxdSlug: 'a" }' },
    { letterboxdSlug: "Heat" },
    { letterboxdSlug: "" },
    { letterboxdSlug: 5 },
    { boxdCode: "a/b" },
    { boxdCode: "" },
    { letterboxdSlug: "heat-1995", boxdCode: "2bg8" },
    { letterboxdSlug: "heat-1995", imdbId: "tt0113277" },
  ])("refuses %j", async (query) => {
    const { s } = linkServices();
    expect((await post(s, { queries: [query] })).status).toBe(400);
  });
});
