import { readFileSync } from "node:fs";
import type {
  ApiErrorResponse,
  GogLibraryResponse,
  GogWishlistResponse,
} from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { MetadataCache } from "../cache.ts";
import { USER_AGENT } from "../net/safe-fetch.ts";
import { createIgdbClient } from "../providers/igdb/client.ts";
import { offlineFilmLinks } from "../../test/offline-film-links.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { ProviderQueues } from "../queue.ts";
import { STATUS, SourceError } from "./errors.ts";
import {
  createGogSources,
  gogDataOf,
  MAX_GOG_PAGES,
  requireUser,
} from "./gog.ts";
import { createLetterboxdSources } from "./letterboxd.ts";
import { createSteamSources } from "./steam.ts";

/** The recorded answers' profile and user id (G1's placeholders). */
const USER = "gog-test-user";
const USER_ID = "1000000000001";
const GALAXY_ID = "50000000000000001";

function fixture(name: string): string {
  return readFileSync(
    new URL(`../../test/fixtures/gog/${name}`, import.meta.url),
    "utf8",
  );
}

/** The recorded library's page 1, claiming `pages` pages (it claims 8). */
function libraryPage1(pages: number): string {
  return JSON.stringify({
    ...JSON.parse(fixture("library-page-1.json")),
    pages,
  });
}

type Route = (url: URL) => Response | Promise<Response>;

/** A fake GOG answering each path with its route, 404 otherwise; it records what it was asked. */
function fakeGog(routes: Record<string, Route>) {
  const urls: string[] = [];
  const agents: (string | null)[] = [];
  const fetchFn = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = new URL(String(input));
    urls.push(url.href);
    agents.push(new Headers(init?.headers).get("user-agent"));
    const route =
      routes[`${url.pathname}${url.search}`] ?? routes[url.pathname];
    return route === undefined
      ? new Response("", { status: 404 })
      : await route(url);
  }) as typeof fetch;
  return { fetch: fetchFn, urls, agents };
}

const json = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "application/json" },
  });
const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html" } });

const LIBRARY = `/u/${USER}/games/stats`;
const WISHLIST = `/u/${USER}/wishlist`;
const SEARCH = `/public_wishlist/${USER_ID}/search`;

function library(pages = 2) {
  return fakeGog({
    [`${LIBRARY}?page=1`]: () => json(libraryPage1(pages)),
    [`${LIBRARY}?page=2`]: () => json(fixture("library-page-last.json")),
  });
}

function wishlist(
  page2: Route = () => json(fixture("wishlist-search-page-2.json")),
) {
  return fakeGog({
    [WISHLIST]: () => html(fixture("wishlist-page.html")),
    [SEARCH]: page2,
  });
}

async function failure(promise: Promise<unknown>): Promise<SourceError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SourceError);
    return error as SourceError;
  }
  throw new Error("expected a failure");
}

describe("requireUser", () => {
  it("reads a profile name or URL, and refuses anything else", () => {
    expect(requireUser(` https://www.gog.com/u/${USER}/games `)).toBe(USER);
    expect(() => requireUser(" ")).toThrow(/Enter a GOG profile/);
    expect(() => requireUser("a b")).toThrow(/isn't a GOG profile/);
  });
});

describe("the GOG library", () => {
  it("reads every page up to `pages`, in delivery order, without the stats", async () => {
    const gog = library();
    const { items } = await createGogSources({ fetch: gog.fetch }).library(
      USER,
    );
    expect(items.map((game) => game.productId)).toEqual([
      "1207659252",
      "1",
      "1207661313",
      "1207661323",
      "1724299977",
      "1959845271",
      "1990946201",
    ]);
    expect(items[0]).toEqual({
      productId: "1207659252",
      slug: "tzar_the_burden_of_the_crown",
      title: "Tzar: The Burden of the Crown",
      imageUrl:
        "https://images.gog-statics.com/e0618679363b68f5bd23f28e09e16d419e7b923c9ecd64b9d56e86d09740481f.png",
    });
    // Two games of one pack keep their own product ids and share the pack's slug.
    expect(items.filter((g) => g.slug === "quest_for_glory")).toHaveLength(2);
    expect(JSON.stringify(items)).not.toContain(GALAXY_ID);
    expect(gog.urls).toEqual([
      `https://www.gog.com${LIBRARY}?page=1`,
      `https://www.gog.com${LIBRARY}?page=2`,
    ]);
    expect(gog.agents).toEqual([USER_AGENT, USER_AGENT]);
  });

  it("trusts the pages, not `total`", async () => {
    // The recorded page says 362 in all; the two pages hold 7.
    const { items } = await createGogSources({
      fetch: library().fetch,
    }).library(USER);
    expect(items).toHaveLength(7);
  });

  it("fails as a whole when a later page fails", async () => {
    const gog = library(3);
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).library(USER),
    );
    expect(error.status).toBe(STATUS.notFound);
  });

  it("answers an unknown profile with a 404 that says so", async () => {
    const error = await failure(
      createGogSources({ fetch: fakeGog({}).fetch }).library("nobody"),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toContain('no public profile called "nobody"');
  });

  it("answers a refused profile as private", async () => {
    const gog = fakeGog({ [LIBRARY]: () => json("{}", 403) });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).library(USER),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toMatch(/private/);
  });

  it("answers a library with no games as private or empty", async () => {
    const empty = JSON.stringify({
      page: 1,
      pages: 1,
      _embedded: { items: [] },
    });
    const gog = fakeGog({ [LIBRARY]: () => json(empty) });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).library(USER),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toMatch(/private/);
  });

  it.each([
    ["no `_embedded`", JSON.stringify({ pages: 1 })],
    ["no `pages`", JSON.stringify({ _embedded: { items: [] } })],
    [
      "rows without a usable game",
      JSON.stringify({
        pages: 1,
        _embedded: { items: [{ game: { id: "x" } }] },
      }),
    ],
    ["HTML", "<html></html>"],
  ])("fails clearly on an answer with %s", async (_what, body) => {
    const gog = fakeGog({ [LIBRARY]: () => json(body) });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).library(USER),
    );
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).toMatch(/GOG/);
  });

  it("refuses a profile that isn't one without calling GOG", async () => {
    const gog = fakeGog({});
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).library("../x"),
    );
    expect(error.status).toBe(STATUS.badRequest);
    expect(gog.urls).toEqual([]);
  });

  it("says GOG didn't answer when the fetch fails", async () => {
    const error = await failure(
      createGogSources({
        fetch: () => Promise.reject(new Error("offline")),
      }).library(USER),
    );
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).toMatch(/didn't answer/);
  });
});

describe("the GOG wishlist", () => {
  it("reads page 1 from the page's gogData and the later pages from GOG's JSON", async () => {
    const gog = wishlist();
    const result = await createGogSources({ fetch: gog.fetch }).wishlist(USER);
    expect(result.items.map((game) => [game.productId, game.slug])).toEqual([
      ["1092710223", "blade_of_darkness"],
      ["1214553287", "legacy_of_kain_soul_reaver_12_remastered"],
      ["1423481910", "majesty_gold_hd"],
      ["2084944775", "hexplore"],
      ["1988363275", "encased_a_scifi_postapocalyptic_rpg"],
      ["1312824873", "fallout_new_vegas_ultimate_edition"],
    ]);
    expect(result.items[0]?.title).toBe("Blade of Darkness");
    expect(result).not.toHaveProperty("total");
    expect(gog.urls).toEqual([
      `https://www.gog.com${WISHLIST}`,
      `https://www.gog.com${SEARCH}?mediaType=0&page=2&sortBy=date_added`,
    ]);
    // The user ids reach only GOG's own URL, never the answer.
    expect(JSON.stringify(result)).not.toContain(USER_ID);
    expect(JSON.stringify(result)).not.toContain(GALAXY_ID);
  });

  it("reads a user id GOG gives as a string of digits", async () => {
    const page = fixture("wishlist-page.html").replace(
      `"userInfo":{"id":${USER_ID}`,
      `"userInfo":{"id":"${USER_ID}"`,
    );
    expect(page).toContain(`"id":"${USER_ID}"`);
    const gog = fakeGog({
      [WISHLIST]: () => html(page),
      [SEARCH]: () => json(fixture("wishlist-search-page-2.json")),
    });
    const result = await createGogSources({ fetch: gog.fetch }).wishlist(USER);
    expect(result.items).toHaveLength(6);
    expect(gog.urls[1]).toContain(SEARCH);
  });

  it("keeps a string user id's digits past the safe integer range", async () => {
    const longId = "90071992547409931";
    expect(Number.isSafeInteger(Number(longId))).toBe(false);
    const page = fixture("wishlist-page.html").replace(
      `"userInfo":{"id":${USER_ID}`,
      `"userInfo":{"id":"${longId}"`,
    );
    const gog = fakeGog({
      [WISHLIST]: () => html(page),
      [`/public_wishlist/${longId}/search`]: () =>
        json(fixture("wishlist-search-page-2.json")),
    });
    const result = await createGogSources({ fetch: gog.fetch }).wishlist(USER);
    expect(result.items).toHaveLength(6);
    expect(gog.urls[1]).toContain(`/public_wishlist/${longId}/search`);
  });

  it("delivers page 1 with GOG's total when a later page fails", async () => {
    const result = await createGogSources({
      fetch: wishlist(() => json("{}", 500)).fetch,
    }).wishlist(USER);
    expect(result.items).toHaveLength(3);
    expect(result.total).toBe(156);
  });

  it("delivers what it read with GOG's total when the wishlist has more pages than it reads", async () => {
    const gog = fakeGog({
      [WISHLIST]: () =>
        html(
          fixture("wishlist-page.html").replace(
            '"totalPages":2',
            `"totalPages":${MAX_GOG_PAGES + 1}`,
          ),
        ),
      [SEARCH]: () => json(fixture("wishlist-search-page-2.json")),
    });
    const result = await createGogSources({ fetch: gog.fetch }).wishlist(USER);
    expect(gog.urls).toHaveLength(MAX_GOG_PAGES);
    expect(result.total).toBe(156);
  });

  it("keeps a game whose slug has a hyphen", async () => {
    const page2 = JSON.parse(fixture("wishlist-search-page-2.json")) as {
      products: { slug: string }[];
    };
    page2.products[0]!.slug = "some-game_2";
    const result = await createGogSources({
      fetch: wishlist(() => json(JSON.stringify(page2))).fetch,
    }).wishlist(USER);
    expect(result.items.map((game) => game.slug)).toContain("some-game_2");
  });

  it("delivers page 1 with GOG's total when a later page isn't the measured shape", async () => {
    const result = await createGogSources({
      fetch: wishlist(() => json(JSON.stringify({ products: [] }))).fetch,
    }).wishlist(USER);
    expect(result.total).toBe(156);
  });

  it("answers an unknown profile with a 404 that says so", async () => {
    const gog = fakeGog({
      [WISHLIST]: () => html("<html>Not found</html>", 404),
    });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).wishlist(USER),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toContain(`no public wishlist for "${USER}"`);
  });

  it("answers an empty or private wishlist with a 404 that says so", async () => {
    const page = `<script>var gogData = ${JSON.stringify({
      page: 1,
      totalProducts: 0,
      totalPages: 0,
      products: [],
      userInfo: { id: Number(USER_ID) },
    })};</script>`;
    const gog = fakeGog({ [WISHLIST]: () => html(page) });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).wishlist(USER),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toMatch(/private or empty/);
  });

  it.each([
    ["no gogData", "<html><script>var other = {};</script></html>"],
    [
      "gogData without userInfo.id",
      `<script>var gogData = ${JSON.stringify({ totalPages: 1, totalProducts: 0, products: [] })};</script>`,
    ],
    [
      "a userInfo.id that isn't digits",
      `<script>var gogData = ${JSON.stringify({ totalPages: 1, totalProducts: 0, products: [], userInfo: { id: "12a" } })};</script>`,
    ],
    [
      "gogData without products",
      `<script>var gogData = ${JSON.stringify({ totalPages: 1, userInfo: { id: 1 } })};</script>`,
    ],
    ["a gogData cut off", '<script>var gogData = {"products":['],
  ])("fails clearly on a page with %s", async (_what, page) => {
    const gog = fakeGog({ [WISHLIST]: () => html(page) });
    const error = await failure(
      createGogSources({ fetch: gog.fetch }).wishlist(USER),
    );
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).toMatch(/GOG may have changed it/);
  });
});

describe("gogDataOf", () => {
  it("reads only the gogData assignment, braces in strings included", () => {
    const page = `<script>var a = {"x":1};
      var gogData = {"t":"a } { \\" b","n":{"m":[1,2]}};
      var after = {"y":2};</script>`;
    expect(gogDataOf(page)).toEqual({ t: 'a } { " b', n: { m: [1, 2] } });
  });
});

describe("the GOG endpoints", () => {
  const caches: MetadataCache<never>[] = [];
  afterEach(() => {
    for (const cache of caches.splice(0)) cache.close();
  });
  function app(fetchFn: typeof fetch) {
    const cache = new MetadataCache<never>({ path: ":memory:" });
    const matchCache = new MetadataCache<never>({ path: ":memory:" });
    const timesCache = new MetadataCache<never>({ path: ":memory:" });
    caches.push(cache, matchCache, timesCache);
    const offline = () => Promise.reject(new Error("offline"));
    return createApp({
      cache,
      queues: new ProviderQueues(),
      providers: [],
      steam: createSteamSources({ fetch: offline, env: {} }),
      letterboxd: createLetterboxdSources({ fetch: offline }),
      gog: createGogSources({ fetch: fetchFn }),
      matchCache,
      timesCache,
      igdb: createIgdbClient({ env: {} }),
      ...offlineFilmLinks,
      tmdb: createTmdbClient({ env: {}, fetch: offline }),
    });
  }

  it("answers GET /api/gog/library, kept by no cache", async () => {
    const res = await app(library().fetch).request(
      `/api/gog/library?user=${encodeURIComponent(`https://www.gog.com/u/${USER}`)}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as GogLibraryResponse).items).toHaveLength(7);
  });

  it("answers GET /api/gog/wishlist, kept by no cache", async () => {
    const res = await app(wishlist().fetch).request(
      `/api/gog/wishlist?user=${USER}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as GogWishlistResponse).items).toHaveLength(6);
  });

  it("answers a missing profile with a JSON 400 and an unknown one with a JSON 404", async () => {
    const gog = fakeGog({});
    const missing = await app(gog.fetch).request("/api/gog/wishlist");
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as ApiErrorResponse).error).toMatch(/Enter/);
    const unknown = await app(gog.fetch).request(
      "/api/gog/library?user=nobody",
    );
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as ApiErrorResponse).error).toMatch(
      /nobody/,
    );
  });
});
