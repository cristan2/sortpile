import { createIgdbClient } from "../providers/igdb/client.ts";
import { readFileSync } from "node:fs";
import type {
  ApiErrorResponse,
  SteamLibraryResponse,
  SteamWishlistResponse,
} from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { offlineFilmLinks } from "../../test/offline-film-links.ts";
import { MetadataCache } from "../cache.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { ProviderQueues } from "../queue.ts";
import { createLetterboxdSources } from "./letterboxd.ts";
import { createGogSources } from "./gog.ts";
import {
  createSteamSources,
  MAX_PROFILE_LENGTH,
  parseProfile,
  STATUS,
  SteamSourceError,
} from "./steam.ts";

const FIXTURES = new URL("../../test/fixtures/steam/", import.meta.url);
/** The invented steamID64 of the fixtures. */
const STEAM_ID = "76500000000000001";
/** A test value, never a real key. */
const KEY = "test-steam-key";
const WITH_KEY = { STEAM_API_KEY: KEY };

function fixture(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

/** A recorded body, with the `x-eresult` header a fake `fetch` must set itself (T2). */
function answer(name: string, eresult = 1, status = 200): Response {
  return new Response(fixture(name), {
    status,
    headers: { "content-type": "application/json", "x-eresult": `${eresult}` },
  });
}

/** A fake Steam that answers by endpoint and records every URL asked. */
function fakeSteam(routes: Record<string, () => Response>) {
  const urls: URL[] = [];
  const fetchFn: typeof fetch = (input) => {
    const url = new URL(String(input));
    urls.push(url);
    const route = Object.entries(routes).find(([path]) =>
      url.pathname.includes(path),
    );
    if (route === undefined) return Promise.reject(new Error("no route"));
    return Promise.resolve(route[1]());
  };
  return { fetch: fetchFn, urls };
}

async function failure(promise: Promise<unknown>): Promise<SteamSourceError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SteamSourceError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("parseProfile", () => {
  it.each([
    [STEAM_ID, STEAM_ID],
    [`  ${STEAM_ID}\n`, STEAM_ID],
    [`https://steamcommunity.com/profiles/${STEAM_ID}`, STEAM_ID],
    [
      `https://steamcommunity.com/profiles/${STEAM_ID}/games/?tab=all`,
      STEAM_ID,
    ],
    [`steamcommunity.com/profiles/${STEAM_ID}`, STEAM_ID],
    [`https://store.steampowered.com/wishlist/profiles/${STEAM_ID}/`, STEAM_ID],
    [`HTTPS://STEAMCOMMUNITY.COM/PROFILES/${STEAM_ID}`, STEAM_ID],
  ])("reads %j as a steamID64 with no network call", (text, steamId) => {
    expect(parseProfile(text)).toEqual({ steamId });
  });

  it.each([
    ["example-player", "example-player"],
    ["https://steamcommunity.com/id/example-player/", "example-player"],
    [
      "https://steamcommunity.com/id/example-player?l=english",
      "example-player",
    ],
    [
      "https://store.steampowered.com/wishlist/id/example-player/#x",
      "example-player",
    ],
    // Not 17 digits, so a name, as in resolve_steam_id.
    ["1234567890", "1234567890"],
  ])("reads %j as the vanity name %j", (text, vanity) => {
    expect(parseProfile(text)).toEqual({ vanity });
  });

  it.each(["", "   ", "x".repeat(MAX_PROFILE_LENGTH + 1)])(
    "refuses %j",
    (text) => {
      expect(() => parseProfile(text)).toThrow(SteamSourceError);
    },
  );
});

describe("resolve", () => {
  it("needs no network for a steamID64 without the key", async () => {
    const steam = fakeSteam({});
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    expect(await sources.resolve(STEAM_ID)).toEqual({ steamId: STEAM_ID });
    expect(steam.urls).toEqual([]);
  });

  it("adds the persona name when the key is set", async () => {
    const steam = fakeSteam({
      GetPlayerSummaries: () => answer("get-player-summaries.json"),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    expect(
      await sources.resolve(`https://steamcommunity.com/profiles/${STEAM_ID}/`),
    ).toEqual({ steamId: STEAM_ID, personaName: "Example Player" });
    expect(steam.urls[0]?.searchParams.get("steamids")).toBe(STEAM_ID);
  });

  it("resolves a vanity URL through ResolveVanityURL", async () => {
    const steam = fakeSteam({
      ResolveVanityURL: () => answer("resolve-vanity.json"),
      GetPlayerSummaries: () => answer("get-player-summaries.json"),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    expect(
      await sources.resolve("https://steamcommunity.com/id/example-player/"),
    ).toEqual({ steamId: STEAM_ID, personaName: "Example Player" });
    expect(steam.urls[0]?.searchParams.get("vanityurl")).toBe("example-player");
    expect(steam.urls[0]?.searchParams.get("key")).toBe(KEY);
  });

  it("keeps the steamID64 when the persona name can't be read", async () => {
    const steam = fakeSteam({
      ResolveVanityURL: () => answer("resolve-vanity.json"),
      GetPlayerSummaries: () => new Response("<html>", { status: 500 }),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    expect(await sources.resolve("example-player")).toEqual({
      steamId: STEAM_ID,
    });
  });

  it("says a vanity name needs STEAM_API_KEY when it isn't set", async () => {
    const steam = fakeSteam({});
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    const error = await failure(sources.resolve("example-player"));
    expect(error.status).toBe(STATUS.unavailable);
    expect(error.message).toContain("STEAM_API_KEY");
    expect(steam.urls).toEqual([]);
  });

  it("says when no profile has the name", async () => {
    const steam = fakeSteam({
      ResolveVanityURL: () => answer("resolve-vanity-no-match.json", 42),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    const error = await failure(sources.resolve("no-such-player"));
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toContain('"no-such-player"');
  });

  it("says when Steam refuses the key for a vanity name", async () => {
    const sources = createSteamSources({
      fetch: () =>
        Promise.resolve(
          new Response("<html>Unauthorized</html>", { status: 401 }),
        ),
      env: WITH_KEY,
    });
    const error = await failure(sources.resolve("example-player"));
    expect(error.status).toBe(STATUS.unavailable);
    expect(error.message).toContain("refused");
    expect(error.message).not.toContain(KEY);
  });

  it("never puts the key in a failure's message", async () => {
    const sources = createSteamSources({
      fetch: () => Promise.reject(new Error(`failed: key=${KEY}`)),
      env: WITH_KEY,
    });
    const error = await failure(sources.resolve("example-player"));
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).not.toContain(KEY);
  });
});

describe("wishlist", () => {
  it("maps Steam's items, in Steam's order, with addedAt in milliseconds", async () => {
    const steam = fakeSteam({ GetWishlist: () => answer("get-wishlist.json") });
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    const { items } = await sources.wishlist(STEAM_ID);
    expect(items.map((item) => item.appid)).toEqual([
      620, 413150, 1145350, 1145360, 99999999,
    ]);
    expect(items[0]).toEqual({
      appid: 620,
      priority: 2,
      addedAt: 1_600_000_000_000,
    });
    expect(steam.urls[0]?.searchParams.get("steamid")).toBe(STEAM_ID);
    expect(steam.urls[0]?.searchParams.has("key")).toBe(false);
  });

  it("says a wishlist that can't be read is private or empty", async () => {
    const steam = fakeSteam({
      GetWishlist: () => answer("get-wishlist-private.json", 15),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    const error = await failure(sources.wishlist(STEAM_ID));
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toMatch(/private or empty/);
  });

  it.each(['{"response":{}}', '{"response":{"items":[]}}'])(
    "delivers no rows for a wishlist Steam read and found empty: %s",
    async (body) => {
      const sources = createSteamSources({
        fetch: () =>
          Promise.resolve(
            new Response(body, { headers: { "x-eresult": "1" } }),
          ),
        env: {},
      });
      expect(await sources.wishlist(STEAM_ID)).toEqual({ items: [] });
    },
  );

  it.each([
    ["without Steam's result code", '{"response":{}}', {}],
    ["that isn't Steam's", "{}", { "x-eresult": "1" }],
    ["with a list for its response", '{"response":[]}', { "x-eresult": "1" }],
    [
      "with something else than items",
      '{"response":{"games":[{"appid":620}]}}',
      { "x-eresult": "1" },
    ],
  ])(
    "doesn't take an answer %s for an empty wishlist",
    async (_, body, headers: Record<string, string>) => {
      const sources = createSteamSources({
        fetch: () => Promise.resolve(new Response(body, { headers })),
        env: {},
      });
      const error = await failure(sources.wishlist(STEAM_ID));
      expect(error.status).toBe(STATUS.notFound);
    },
  );

  it.each([
    '{"response":{"items":[{"appid":"620"}]}}',
    '{"response":{"items":null}}',
  ])(
    "reports items it can't use as Steam's failure, not an empty wishlist: %s",
    async (body) => {
      const sources = createSteamSources({
        fetch: () =>
          Promise.resolve(
            new Response(body, { headers: { "x-eresult": "1" } }),
          ),
        env: {},
      });
      const error = await failure(sources.wishlist(STEAM_ID));
      expect(error.status).toBe(STATUS.badGateway);
    },
  );

  it("refuses anything but a steamID64 without calling Steam", async () => {
    const steam = fakeSteam({});
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    const error = await failure(sources.wishlist("example-player"));
    expect(error.status).toBe(STATUS.badRequest);
    expect(steam.urls).toEqual([]);
  });

  it("reports a malformed request's HTML answer as Steam's failure", async () => {
    const sources = createSteamSources({
      fetch: () => Promise.resolve(new Response("<html>", { status: 400 })),
      env: {},
    });
    const error = await failure(sources.wishlist(STEAM_ID));
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).toContain("HTTP 400");
  });
});

describe("library", () => {
  it("maps Steam's games, in Steam's order, using the key", async () => {
    const steam = fakeSteam({
      GetOwnedGames: () => answer("get-owned-games.json"),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    expect(await sources.library(STEAM_ID)).toEqual({
      items: [
        { appid: 413150 },
        { appid: 620 },
        { appid: 1145360 },
        { appid: 99999999 },
      ],
    });
    const asked = steam.urls[0];
    expect(asked?.searchParams.get("steamid")).toBe(STEAM_ID);
    expect(asked?.searchParams.get("key")).toBe(KEY);
    expect(asked?.searchParams.get("include_appinfo")).toBe("1");
    expect(asked?.searchParams.get("include_played_free_games")).toBe("1");
  });

  it("says private game details by the privacy setting's name", async () => {
    const steam = fakeSteam({
      GetOwnedGames: () => answer("get-owned-games-private.json"),
    });
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    const error = await failure(sources.library(STEAM_ID));
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toMatch(/private/);
    expect(error.message).toContain("Game details");
  });

  it("calls games without usable appids a bad answer, not a private profile", async () => {
    const sources = createSteamSources({
      fetch: () =>
        Promise.resolve(
          Response.json({
            response: { game_count: 1, games: [{ name: "x" }] },
          }),
        ),
      env: WITH_KEY,
    });
    const error = await failure(sources.library(STEAM_ID));
    expect(error.status).toBe(STATUS.badGateway);
    expect(error.message).not.toMatch(/private/);
  });

  it("says it needs STEAM_API_KEY, without calling Steam", async () => {
    const steam = fakeSteam({});
    const sources = createSteamSources({ fetch: steam.fetch, env: {} });
    const error = await failure(sources.library(STEAM_ID));
    expect(error.status).toBe(STATUS.unavailable);
    expect(error.message).toContain("STEAM_API_KEY");
    expect(steam.urls).toEqual([]);
  });

  it("says when Steam refuses the key, without the key in the message", async () => {
    const sources = createSteamSources({
      fetch: () =>
        Promise.resolve(
          new Response("<html>Forbidden</html>", { status: 403 }),
        ),
      env: WITH_KEY,
    });
    const error = await failure(sources.library(STEAM_ID));
    expect(error.status).toBe(STATUS.unavailable);
    expect(error.message).toContain("refused");
    expect(error.message).not.toContain(KEY);
  });

  it("refuses anything but a steamID64 without calling Steam", async () => {
    const steam = fakeSteam({});
    const sources = createSteamSources({ fetch: steam.fetch, env: WITH_KEY });
    const error = await failure(sources.library("example-player"));
    expect(error.status).toBe(STATUS.badRequest);
    expect(steam.urls).toEqual([]);
  });
});

describe("the Steam endpoints", () => {
  const caches: MetadataCache<never>[] = [];
  afterEach(() => {
    for (const cache of caches.splice(0)) cache.close();
  });
  function app(fetchFn: typeof fetch, env: Record<string, string> = {}) {
    const cache = new MetadataCache<never>({ path: ":memory:" });
    const matchCache = new MetadataCache<never>({ path: ":memory:" });
    const timesCache = new MetadataCache<never>({ path: ":memory:" });
    caches.push(cache, matchCache, timesCache);
    return createApp({
      cache,
      queues: new ProviderQueues(),
      providers: [],
      steam: createSteamSources({ fetch: fetchFn, env }),
      letterboxd: createLetterboxdSources({ fetch: fetchFn }),
      gog: createGogSources({ fetch: fetchFn }),
      matchCache,
      timesCache,
      igdb: createIgdbClient({ env: {} }),
      ...offlineFilmLinks,
      tmdb: createTmdbClient({
        env: {},
        fetch: () => Promise.reject(new Error("offline")),
      }),
    });
  }
  const steam = fakeSteam({
    GetWishlist: () => answer("get-wishlist.json"),
    GetOwnedGames: () => answer("get-owned-games.json"),
  });

  it("answers GET /api/steam/resolve", async () => {
    const res = await app(steam.fetch).request(
      `/api/steam/resolve?profile=${encodeURIComponent(`https://steamcommunity.com/profiles/${STEAM_ID}`)}`,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ steamId: STEAM_ID });
  });

  it("answers a missing profile with a JSON 400", async () => {
    const res = await app(steam.fetch).request("/api/steam/resolve");
    expect(res.status).toBe(400);
    expect(((await res.json()) as ApiErrorResponse).error).toMatch(/Enter/);
  });

  it("answers GET /api/steam/wishlist", async () => {
    const res = await app(steam.fetch).request(
      `/api/steam/wishlist?steamId=${STEAM_ID}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SteamWishlistResponse;
    expect(body.items).toHaveLength(5);
  });

  it("answers a private wishlist with a JSON 404", async () => {
    const res = await app(() =>
      Promise.resolve(answer("get-wishlist-private.json", 15)),
    ).request(`/api/steam/wishlist?steamId=${STEAM_ID}`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorResponse).error).toMatch(/private/);
  });

  it("answers GET /api/steam/library", async () => {
    const res = await app(steam.fetch, WITH_KEY).request(
      `/api/steam/library?steamId=${STEAM_ID}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SteamLibraryResponse;
    expect(body.items).toHaveLength(4);
  });

  it("answers a library without the key with a JSON 503", async () => {
    const res = await app(steam.fetch).request(
      `/api/steam/library?steamId=${STEAM_ID}`,
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as ApiErrorResponse).error).toContain(
      "STEAM_API_KEY",
    );
  });
});
