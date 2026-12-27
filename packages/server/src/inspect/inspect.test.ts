import { Sessions } from "../access/session.ts";
import type { AccessSettings } from "../config.ts";
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import {
  DEBUG_TOKEN_HEADER,
  INSPECT_PATH,
  isPreviewError,
  sourceKindsOfLink,
  type FetchedPreview,
  type Inspection,
  type ItemInspectionResult,
} from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  fakeIgdb,
  IGDB_TEST_ENV,
  IGDB_TEST_TOKEN,
} from "../../test/fake-igdb.ts";
import {
  startTestServer,
  testFetchOptions,
  type TestServer,
} from "../../test/test-server.ts";
import { createApp, type AppServices } from "../app.ts";
import { MetadataCache, previewFreshMs } from "../cache.ts";
import type { CachedMatch } from "../catalog.ts";
import { lookUpPreviews } from "../previews.ts";
import { createGenericProvider } from "../providers/generic/provider.ts";
import {
  createGogProvider,
  type GogCurrencies,
} from "../providers/gog/provider.ts";
import { createIgdbClient } from "../providers/igdb/client.ts";
import { createIgdbProvider } from "../providers/igdb/provider.ts";
import {
  createItadProvider,
  type ItadGameId,
} from "../providers/itad/provider.ts";
import type { Provider } from "../providers/provider.ts";
import {
  createSteamProvider,
  type SteamTagNames,
} from "../providers/steam/provider.ts";
import { fakeOpenLibrary } from "../../test/fake-open-library.ts";
import {
  createBookLookup,
  type Edition,
} from "../providers/openlibrary/books.ts";
import { createOpenLibraryClient } from "../providers/openlibrary/client.ts";
import { offlineLookups } from "../../test/offline-lookups.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { createTmdbProvider } from "../providers/tmdb/provider.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "../queue.ts";
import { createGogSources } from "../sources/gog.ts";
import { createLetterboxdSources } from "../sources/letterboxd.ts";
import { createSteamSources } from "../sources/steam.ts";
import { currentRecorder } from "./recorder.ts";
import {
  inspect,
  isInspectRefusal,
  parseInspectRequest,
  type InspectServices,
} from "./inspect.ts";

const NOW = 1_700_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURES = new URL("../../test/fixtures/", import.meta.url);

function text(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}
function fixture(name: string): unknown {
  return JSON.parse(text(name));
}
function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Secrets' stand-ins: none of them may appear in an answer. Not real ones. */
const ENV = {
  ...IGDB_TEST_ENV,
  STEAM_API_KEY: "test-steam-api-key-value",
  TMDB_TOKEN: "test-tmdb-token-value",
  ITAD_API_KEY: "test-itad-api-key-value",
  SORTPILE_DEBUG_TOKEN: "test-debug-token-value",
  SORTPILE_PASSWORD: "test-shared-password-value",
  SORTPILE_SESSION_SECRET: "test-session-secret-value-of-some-length",
};
const SECRETS = [...Object.values(ENV), IGDB_TEST_TOKEN];

function expectNoSecret(inspection: unknown): void {
  const text = JSON.stringify(inspection);
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

const closers: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

function memoryCache<P>(): MetadataCache<P> {
  const cache = new MetadataCache<P>({
    path: ":memory:",
    now: () => NOW,
    freshMsOf: previewFreshMs as (value: P, key: string) => number,
  });
  closers.push(() => cache.close());
  return cache;
}

const offline: typeof fetch = () => Promise.reject(new Error("offline"));

/** Steam's recorded GetItems and GetTagList answers. */
const steamFetch: typeof fetch = async (input) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.pathname.includes("GetTagList"))
    return answer(fixture("steam/get-tag-list.json"));
  return new Response(text("steam/get-items.json"), {
    headers: { "content-type": "application/json", "x-eresult": "1" },
  });
};

/** TMDB's recorded movie details for `/3/movie/603`. */
const tmdbFetch: typeof fetch = async (input) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  return url.pathname === "/3/movie/603"
    ? answer(fixture("tmdb/movie-603.json"))
    : answer(fixture("tmdb/movie-not-found.json"), 404);
};

/** GOG's recorded Prices for Romania, whatever is asked. */
const gogFetch: typeof fetch = async () =>
  answer(fixture("gog/prices-ro-all-currencies.json"));

/** IsThereAnyDeal's recorded title lookup and Prices, as the ITAD provider's tests replay them. */
const itadFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const asked = JSON.parse(String(init?.body)) as string[];
  if (url.pathname === "/lookup/id/title/v1") {
    const titles = fixture("itad/lookup-id-title-pages.json") as Record<
      string,
      string | null
    >;
    return answer(Object.fromEntries(asked.map((t) => [t, titles[t] ?? null])));
  }
  if (url.pathname === "/games/prices/v3") {
    const entries = fixture(
      `itad/prices-ro-shop-${url.searchParams.get("shops")}.json`,
    ) as { id: string }[];
    return answer(entries.filter((e) => asked.includes(e.id)));
  }
  return answer({}, 404);
};

/** Stands for the generic provider behind GOG and ITAD: the store pages' titles, as their tests do. */
const storePages: Provider = {
  name: "generic",
  maxBatch: 1,
  handles: () => true,
  fetchMany: async (keys) =>
    new Map(
      keys.map((key) => [
        key,
        key === "gog:slug:cyberpunk_2077"
          ? {
              title: "Cyberpunk 2077",
              site: "GOG.com",
              gogProductId: "2093619782",
              fetchedAt: NOW,
            }
          : {
              title: "Guns of Eschaton | Humble Bundle",
              site: "Humble Bundle",
              fetchedAt: NOW,
            },
      ]),
    ),
};

interface Setup {
  readonly services: InspectServices;
  readonly cache: MetadataCache<FetchedPreview>;
  readonly igdb: ReturnType<typeof fakeIgdb>;
}

/** The server's providers, in main.ts's order, each replaying recorded answers. */
function setup(server?: TestServer, generic?: Provider): Setup {
  const cache = memoryCache<FetchedPreview>();
  const queues = new ProviderQueues({
    ...PROVIDER_LIMITS,
    itad: { concurrency: 1, minIntervalMs: 0 },
  });
  const igdb = fakeIgdb();
  const igdbClient = createIgdbClient({
    env: ENV,
    fetch: igdb.fetch,
    now: () => NOW,
  });
  const page =
    generic ??
    createGenericProvider({
      ...(server !== undefined && { fetch: testFetchOptions(server) }),
      now: () => NOW,
    });
  const services: InspectServices = {
    cache,
    queues,
    providers: [
      createSteamProvider({
        tagCache: memoryCache<SteamTagNames>(),
        fetch: steamFetch,
        now: () => NOW,
      }),
      createTmdbProvider({ env: ENV, fetch: tmdbFetch, now: () => NOW }),
      createIgdbProvider({ client: igdbClient, now: () => NOW }),
      createGogProvider({
        page: storePages,
        pageCache: cache,
        queues,
        currencyCache: memoryCache<GogCurrencies>(),
        fetch: gogFetch,
        now: () => NOW,
        log: () => {},
      }),
      createItadProvider({
        page: storePages,
        pageCache: cache,
        queues,
        idCache: memoryCache<ItadGameId>(),
        env: ENV,
        fetch: itadFetch,
        now: () => NOW,
        log: () => {},
      }),
      page,
    ],
    matchCache: memoryCache<CachedMatch>(),
    ...offlineLookups,
    books: createBookLookup({
      client: createOpenLibraryClient({
        queues,
        fetch: fakeOpenLibrary().fetch,
      }),
      editionCache: memoryCache<Edition | null>(),
    }),
    tmdb: createTmdbClient({ env: ENV, fetch: tmdbFetch }),
    igdb: igdbClient,
    steam: createSteamSources({ fetch: offline, env: {} }),
    letterboxd: createLetterboxdSources({ fetch: offline }),
    gog: createGogSources({ fetch: offline }),
  };
  return { services, cache, igdb };
}

async function inspected(
  url: string,
  services: InspectServices,
  country?: string,
): Promise<Inspection> {
  const result = await inspect(
    { url, ...(country !== undefined && { country }) },
    services,
    ENV,
  );
  if (isInspectRefusal(result)) throw new Error(result.error);
  expectNoSecret(result);
  return result;
}

function itemResult(inspection: Inspection): ItemInspectionResult {
  if (inspection.result.target !== "item") throw new Error("Not an Item");
  return inspection.result;
}

/** A test server: `/game` is a made-up game page, `/challenge` Cloudflare's 403 wall, `/moved` a redirect. */
async function storeServer(): Promise<TestServer> {
  const server = await startTestServer((request, response: ServerResponse) => {
    if (request.url === "/challenge") {
      response
        .writeHead(403, {
          "content-type": "text/html; charset=UTF-8",
          "cf-mitigated": "challenge",
          server: "cloudflare",
          "set-cookie": "__cf_bm=session-cookie",
        })
        .end(text("inspect/cloudflare-challenge.html"));
    } else if (request.url === "/moved") {
      response.writeHead(301, { location: "/game" }).end();
    } else {
      response
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(text("inspect/game-page.html"));
    }
  });
  closers.push(() => server.close());
  return server;
}

describe("inspect: a generic page", () => {
  it("answers the preview, the page's metadata but not its body, its routing and its requests", async () => {
    const server = await storeServer();
    const { services } = setup(server);
    const url = `${server.origin}/game`;
    const inspection = await inspected(url, services);

    const result = itemResult(inspection);
    expect(result.preview).toMatchObject({
      title: "Sortpile Test Game",
      site: "Test Store",
      pageType: "VideoGame",
    });
    expect(result).not.toHaveProperty("cached");
    expect(inspection.routing).toMatchObject({
      url,
      key: `url:public.test:${server.port}/game`,
      cacheKey: `url:public.test:${server.port}/game`,
      provider: "generic",
      type: "game",
      catalog: "igdb",
    });
    expect(inspection.summary).toMatchObject({
      provider: "generic",
      status: 200,
      challenge: { challenged: false, marks: [] },
    });

    const [page] = inspection.metadata;
    expect(page).toMatchObject({
      kind: "page",
      url,
      status: 200,
      title: "Sortpile Test Game | Test Store",
      canonical: "https://store.example/game/sortpile-test-game",
    });
    if (page?.kind !== "page") throw new Error("No page");
    // Every <meta> tag, the second og:title included, which the preview skips.
    expect(page.meta).toContainEqual({
      property: "og:title",
      content: "A second og:title, which readPage skips",
    });
    expect(page.meta).toHaveLength(6);
    expect(page.jsonLd).toHaveLength(2);
    expect(page.jsonLd[0]?.text).toContain('"VideoGame"');
    expect(JSON.stringify(inspection)).not.toContain(
      "BODY-TEXT-NEVER-RECORDED",
    );

    // The https attempt finds no TLS on the test server; the http one answers.
    const answered = inspection.requests.find((r) => r.status === 200);
    expect(answered).toMatchObject({
      method: "GET",
      url,
      finalUrl: url,
      contentType: "text/html; charset=utf-8",
    });
    expect(answered?.bytes).toBeGreaterThan(0);
    expect(inspection.requests[0]).toMatchObject({
      url: url.replace("http:", "https:"),
    });
    expect(inspection.requests[0]?.error).toBeDefined();
  });

  it("flags Cloudflare's 403 challenge, with the title of its page, and doesn't record its cookie", async () => {
    const server = await storeServer();
    const { services } = setup(server);
    const inspection = await inspected(`${server.origin}/challenge`, services);
    // The Card shows the canonical (https) attempt's error, which the test server, without TLS, fails.
    expect(itemResult(inspection).preview).toHaveProperty("error");
    const refused = inspection.requests.find((r) => r.status === 403);
    expect(refused).toMatchObject({
      title: "Just a moment...",
      headers: { "cf-mitigated": "challenge" },
    });
    expect(refused?.headers).not.toHaveProperty("set-cookie");
    expect(JSON.stringify(inspection)).not.toContain("session-cookie");
    expect(inspection.summary.status).toBe(403);
    expect(inspection.summary.challenge.challenged).toBe(true);
    expect(inspection.summary.challenge.marks.map((m) => m.rule)).toEqual([
      "blocking-status",
      "cloudflare-header",
      "cloudflare-title",
    ]);
    // Asked once: no retry, no other User-Agent (ADR 0004).
    const asked = server.requests.filter((r) => r.url === "/challenge");
    expect(asked).toHaveLength(1);
    expect(asked[0]?.headers["user-agent"]).toBe("sortpile (link previews)");
  });

  it("records a redirect and the URL it led to", async () => {
    const server = await storeServer();
    const { services } = setup(server);
    const inspection = await inspected(`${server.origin}/moved`, services);
    const answered = inspection.requests.find((r) => r.status === 200);
    expect(answered).toMatchObject({
      url: `${server.origin}/moved`,
      finalUrl: `${server.origin}/game`,
      redirects: [{ url: `${server.origin}/moved`, status: 301 }],
    });
  });

  it("bypasses the cache and never writes it, but shows its entry with its age", async () => {
    const server = await storeServer();
    const { services, cache } = setup(server);
    const url = `${server.origin}/game`;
    const key = `url:public.test:${server.port}/game`;
    const old = { title: "Cached", site: "s", fetchedAt: NOW - DAY_MS };
    cache.put(key, { ok: true, preview: old });

    const inspection = await inspected(url, services);
    expect(itemResult(inspection).preview).toMatchObject({
      title: "Sortpile Test Game",
    });
    expect(itemResult(inspection).cached).toEqual({
      key,
      entry: old,
      ageMs: 0,
      fresh: true,
    });
    expect(inspection.summary.cachedAgeMs).toBe(0);
    expect(server.requests.some((r) => r.url === "/game")).toBe(true);
    // Still the old entry.
    expect(cache.peek(key)?.entry).toEqual({ ok: true, preview: old });

    // A page never cached stays uncached.
    await inspected(`${server.origin}/moved`, services);
    expect(cache.peek(`url:public.test:${server.port}/moved`)).toBeUndefined();
  });

  it("never lends its recorder to a preview fetched at the same time", async () => {
    // A provider that notes, for each key, whether it ran with a recorder on.
    const sawRecorder = new Map<string, boolean>();
    const noting: Provider = {
      name: "generic",
      maxBatch: 1,
      handles: () => true,
      fetchMany: async (keys) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        for (const key of keys)
          sawRecorder.set(key, currentRecorder() !== undefined);
        return new Map(
          keys.map((key) => [key, { title: key, site: "s", fetchedAt: NOW }]),
        );
      },
    };
    const { services, cache } = setup(undefined, noting);
    // One fetch at a time, so the normal one starts as the inspection's ends.
    const one = {
      ...services,
      queues: new ProviderQueues({
        ...PROVIDER_LIMITS,
        generic: { concurrency: 1, minIntervalMs: 0 },
      }),
    };
    await Promise.all([
      inspected("https://example.com/inspected", one),
      lookUpPreviews(["https://example.com/normal"], one),
    ]);
    expect(Object.fromEntries(sawRecorder)).toEqual({
      "url:example.com/inspected": true,
      "url:example.com/normal": false,
    });
    expect(cache.peek("url:example.com/normal")?.entry.ok).toBe(true);
    expect(cache.peek("url:example.com/inspected")).toBeUndefined();
  });
});

describe("inspect: a delisted GOG game", () => {
  it("records the catalog page it redirected to, though it gives no preview", async () => {
    const generic = createGenericProvider({
      fetchPage: async () => ({
        url: new URL("https://www.gog.com/games"),
        status: 200,
        contentType: "text/html",
        body: Buffer.from("<title>GOG catalog</title>"),
        truncated: false,
      }),
    });
    const { services } = setup();
    const inspection = await inspected(
      "https://www.gog.com/en/game/fallout_classic",
      { ...services, providers: [generic] },
    );
    expect(itemResult(inspection).preview).toHaveProperty("error");
    expect(inspection.metadata).toMatchObject([
      { kind: "page", title: "GOG catalog" },
    ]);
  });
});

describe("inspect: the API providers", () => {
  it("a Steam link: GetItems' and GetTagList's raw JSON, and IGDB's catalog match, token redacted", async () => {
    const { services, igdb } = setup();
    const inspection = await inspected(
      "https://store.steampowered.com/app/620/Portal_2/",
      services,
    );
    const result = itemResult(inspection);
    expect(result.preview).toMatchObject({ title: "Portal 2" });
    expect(isPreviewError(result.preview)).toBe(false);
    expect(inspection.routing).toMatchObject({
      key: "steam:app:620",
      cacheKey: "country:US|steam:app:620",
      provider: "steam",
      country: "US",
      type: "game",
      catalog: "igdb",
    });
    expect(result.catalog?.query).toEqual({ steamAppId: "620" });
    expect(result.catalog?.match).toMatchObject({ catalog: "igdb" });
    const urls = inspection.requests.map((r) => new URL(r.url).host);
    expect(urls).toEqual(
      expect.arrayContaining([
        "api.steampowered.com",
        "id.twitch.tv",
        "api.igdb.com",
      ]),
    );
    expect(
      inspection.metadata.filter((block) => block.kind === "json"),
    ).toHaveLength(4);
    // Twitch's token was recorded, and redacted.
    expect(igdb.tokenRequests).toBe(1);
    expect(JSON.stringify(inspection)).toContain("[redacted]");
  });

  it("summarizes the link's own status, not the catalog match's", async () => {
    const { services } = setup();
    const steam = createSteamProvider({
      tagCache: memoryCache<SteamTagNames>(),
      fetch: async () => answer({}, 500),
      now: () => NOW,
    });
    const inspection = await inspected(
      "https://store.steampowered.com/app/620/",
      { ...services, providers: [steam] },
    );
    expect(inspection.requests.at(-1)?.status).toBe(200);
    expect(inspection.summary.status).toBe(500);
  });

  it("a TMDB link", async () => {
    const { services } = setup();
    const inspection = await inspected(
      "https://www.themoviedb.org/movie/603-the-matrix",
      services,
    );
    expect(itemResult(inspection).preview).toMatchObject({
      title: "The Matrix",
    });
    expect(inspection.routing).toMatchObject({
      provider: "tmdb",
      type: "film",
      catalog: "tmdb",
    });
    expect(inspection.requests).toMatchObject([{ method: "GET", status: 200 }]);
    expect(inspection.metadata).toMatchObject([{ kind: "json" }]);
  });

  it("an IGDB link", async () => {
    const { services } = setup();
    const inspection = await inspected(
      "https://www.igdb.com/games/portal-2",
      services,
    );
    expect(itemResult(inspection).preview).toMatchObject({
      title: "Portal 2",
    });
    expect(inspection.summary.provider).toBe("igdb");
    expect(inspection.requests.map((r) => new URL(r.url).host)).toEqual([
      "id.twitch.tv",
      "api.igdb.com",
    ]);
  });

  it("a GOG link: its page afresh, GOG's Prices, and the catalog query of its product id", async () => {
    const { services } = setup();
    const inspection = await inspected(
      "https://www.gog.com/en/game/cyberpunk_2077",
      services,
      "RO",
    );
    expect(itemResult(inspection).preview).toMatchObject({
      title: "Cyberpunk 2077",
    });
    expect(inspection.routing).toMatchObject({
      provider: "gog",
      country: "RO",
      type: "game",
    });
    expect(itemResult(inspection).catalog?.query).toEqual({
      gogProductId: "2093619782",
    });
    expect(
      inspection.requests.some((r) => r.url.startsWith("https://api.gog.com/")),
    ).toBe(true);
  });

  it("a Goodreads link: its book's match, and no request to Goodreads", async () => {
    const { services } = setup();
    const inspection = await inspected(
      "https://www.goodreads.com/book/show/104.Dune",
      services,
    );
    expect(itemResult(inspection).catalog).toEqual({
      query: { goodreadsId: "104" },
      match: {
        catalog: "openlibrary",
        id: "OL893414W",
        url: "https://openlibrary.org/works/OL893414W",
      },
    });
    expect(inspection.routing).toMatchObject({
      key: "goodreads:book:104",
      type: "book",
      catalog: "openlibrary",
    });
    expect(inspection.requests.map((r) => new URL(r.url).host)).toEqual([
      "openlibrary.org",
    ]);
  });

  it("an ITAD link", async () => {
    const { services } = setup();
    const inspection = await inspected(
      "https://www.humblebundle.com/store/guns-of-eschaton",
      services,
      "RO",
    );
    expect(inspection.summary.provider).toBe("itad");
    expect(itemResult(inspection).preview).toMatchObject({
      title: "Guns of Eschaton | Humble Bundle",
    });
    expect(
      inspection.requests.every(
        (r) => new URL(r.url).host === "api.isthereanydeal.com",
      ),
    ).toBe(true);
    expect(inspection.requests.length).toBeGreaterThan(0);
  });
});

describe("inspect: links it doesn't fetch", () => {
  it("answers a link that isn't a URL with the Card's error, and no requests", async () => {
    const { services } = setup();
    const inspection = await inspected("not a link", services);
    expect(itemResult(inspection).preview).toEqual({
      error: "Not an http or https URL",
    });
    expect(inspection.requests).toEqual([]);
    expect(inspection.routing).toEqual({ url: "not a link" });
  });
});

describe("sourceKindsOfLink", () => {
  it.each([
    ["https://letterboxd.com/someone/", ["letterboxd-diary"]],
    ["https://letterboxd.com/someone/films/diary/", ["letterboxd-diary"]],
    ["https://letterboxd.com/someone/watchlist/", ["letterboxd-zip"]],
    ["https://letterboxd.com/someone/list/best/", ["letterboxd-zip"]],
    [
      "https://store.steampowered.com/wishlist/profiles/76500000000000001",
      ["steam-wishlist", "steam-library"],
    ],
    ["gog.com/u/someone", ["gog-library", "gog-wishlist"]],
    ["steamcommunity.com/id/someone", ["steam-wishlist", "steam-library"]],
    [
      "https://steamcommunity.com/ID/Someone",
      ["steam-wishlist", "steam-library"],
    ],
    ["mailto:gog.com/u/someone", []],
    ["not a link", []],
    ["https://store.steampowered.com/app/620/", []],
    ["https://letterboxd.com/someone/film/the-matrix/", []],
    ["https://letterboxd.com/film/the-matrix/", []],
    ["https://letterboxd.com/director/someone/", []],
    ["https://www.gog.com/en/u/someone", ["gog-library", "gog-wishlist"]],
    ["https://www.gog.com/en/game/u", []],
  ])("%s", (url, kinds) => {
    expect(sourceKindsOfLink(url)).toEqual(kinds);
  });
});

describe("parseInspectRequest", () => {
  it("takes { url, country?, kind? }", () => {
    expect(parseInspectRequest({ url: "a", country: "RO" })).toEqual({
      url: "a",
      country: "RO",
    });
    expect(parseInspectRequest({ url: "a", kind: "gog-library" })).toEqual({
      url: "a",
      kind: "gog-library",
    });
  });

  it.each([
    [null],
    [{}],
    [{ url: "" }],
    [{ url: "a".repeat(2049) }],
    [{ url: "a", country: "ro" }],
    [{ url: "a", kind: "nope" }],
  ])("refuses %o", (body) => {
    expect(parseInspectRequest(body)).toMatchObject({ status: 400 });
  });
});

describe("POST /api/inspect", () => {
  function app(debugToken?: string, settings?: AccessSettings) {
    const { services } = setup(undefined, {
      name: "generic",
      maxBatch: 1,
      handles: () => true,
      fetchMany: async (keys) =>
        new Map(keys.map((k) => [k, { title: k, site: "s", fetchedAt: 1 }])),
    });
    return createApp(services as AppServices, {
      ...(debugToken !== undefined && { debugToken }),
      ...(settings !== undefined && { access: { settings } }),
      env: ENV,
    });
  }

  function post(
    target: ReturnType<typeof app>,
    body: unknown,
    token?: string,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return Promise.resolve(
      target.request(INSPECT_PATH, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token !== undefined && { [DEBUG_TOKEN_HEADER]: token }),
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  }

  const BODY = { url: "https://example.com/a" };

  it("doesn't exist without SORTPILE_DEBUG_TOKEN", async () => {
    for (const token of [undefined, "", "  "]) {
      const res = await post(app(token), BODY, ENV.SORTPILE_DEBUG_TOKEN);
      expect(res.status).toBe(404);
    }
  });

  it("answers 404 to a request without the token or with another", async () => {
    const target = app(ENV.SORTPILE_DEBUG_TOKEN);
    expect((await post(target, BODY)).status).toBe(404);
    expect((await post(target, BODY, "wrong")).status).toBe(404);
    expect(
      (await post(target, BODY, `${ENV.SORTPILE_DEBUG_TOKEN}x`)).status,
    ).toBe(404);
  });

  it("inspects for a request with the token, uncached by any browser", async () => {
    const res = await post(
      app(ENV.SORTPILE_DEBUG_TOKEN),
      BODY,
      ENV.SORTPILE_DEBUG_TOKEN,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const inspection = (await res.json()) as Inspection;
    expect(inspection.result).toMatchObject({
      target: "item",
      preview: { title: "url:example.com/a" },
    });
    expect(inspection.routing.key).toBe("url:example.com/a");
  });

  it("needs a session too with access control on, and never returns its secrets", async () => {
    const token = ENV.SORTPILE_DEBUG_TOKEN;
    const settings: AccessSettings = {
      sessionSecret: ENV.SORTPILE_SESSION_SECRET,
      origin: "http://localhost:8080",
      steamSignIn: false,
      password: ENV.SORTPILE_PASSWORD,
      blockedSteamIds: new Set(),
    };
    const target = app(token, settings);
    const session = new Sessions(settings).open({ way: "password" });
    const headers = { cookie: `sortpile-session=${session}` };
    for (const secret of [settings.password, settings.sessionSecret]) {
      // The preview's title repeats the link, so the secret would come back in it.
      const body = { url: `https://example.com/${secret}` };
      expect((await post(target, body, token)).status).toBe(401);
      const res = await post(target, body, token, headers);
      expect(res.status).toBe(200);
      const inspection: unknown = await res.json();
      expectNoSecret(inspection);
      expect(JSON.stringify(inspection)).toContain("[redacted]");
    }
  });

  it("refuses a bad body with 400, and answers a Source link with its kinds", async () => {
    const target = app(ENV.SORTPILE_DEBUG_TOKEN);
    expect((await post(target, {}, ENV.SORTPILE_DEBUG_TOKEN)).status).toBe(400);
    const res = await post(
      target,
      { url: "https://steamcommunity.com/id/someone" },
      ENV.SORTPILE_DEBUG_TOKEN,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      result: { target: "source", kinds: [{}, {}] },
    });
  });
});
