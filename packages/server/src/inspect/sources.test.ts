import { readFileSync } from "node:fs";
import {
  MAX_INSPECTION_ROWS,
  type InspectRequest,
  type Inspection,
  type SourceKindInspection,
} from "@sortpile/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MetadataCache } from "../cache.ts";
import { createIgdbClient } from "../providers/igdb/client.ts";
import { offlineLookups } from "../../test/offline-lookups.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { ProviderQueues } from "../queue.ts";
import { createGogSources } from "../sources/gog.ts";
import { createLetterboxdSources } from "../sources/letterboxd.ts";
import { createOpenLibraryClient } from "../providers/openlibrary/client.ts";
import { createOpenLibrarySources } from "../sources/open-library.ts";
import { createSteamSources } from "../sources/steam.ts";
import { inspect, isInspectRefusal, type InspectServices } from "./inspect.ts";
import { LETTERBOXD_EXPORT_ONLY } from "./sources.ts";
import {
  MAX_SOURCE_RECORDED_BYTES,
  recordingSourceFetch,
} from "./source-fetch.ts";
import { Recorder, withRecorder } from "./recorder.ts";

/** The fixtures' invented ids (G1's placeholders). */
const STEAM_ID = "76500000000000001";
const GOG_USER = "gog-test-user";
const GOG_USER_ID = "1000000000001";
/** Stand-ins for the secrets: none may appear in an answer. */
const ENV = {
  STEAM_API_KEY: "test-steam-api-key-value",
  SORTPILE_DEBUG_TOKEN: "test-debug-token-value",
};

const closers: (() => unknown)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
  vi.restoreAllMocks();
});

function fixture(name: string): string {
  return readFileSync(
    new URL(`../../test/fixtures/${name}`, import.meta.url),
    "utf8",
  );
}

function memoryCache<P>(): MetadataCache<P> {
  const cache = new MetadataCache<P>({ path: ":memory:" });
  closers.push(() => cache.close());
  return cache;
}

const typed = (body: string, type: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": type, "set-cookie": "session=1" },
  });
const json = (name: string) => typed(fixture(name), "application/json");

/** Answers each request with the first route its URL holds, else 404, and notes every URL asked. */
function replay(routes: Record<string, () => Response>) {
  const urls: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    const route = Object.entries(routes).find(([part]) => url.includes(part));
    return route === undefined ? typed("", "text/plain", 404) : route[1]();
  };
  return { fetch: fetchFn, urls };
}

const STEAM_ROUTES = {
  ResolveVanityURL: () => json("steam/resolve-vanity.json"),
  GetPlayerSummaries: () => json("steam/get-player-summaries.json"),
  GetWishlist: () => json("steam/get-wishlist.json"),
  GetOwnedGames: () => json("steam/get-owned-games.json"),
};

const GOG_ROUTES = {
  "games/stats?page=1": () =>
    typed(
      JSON.stringify({
        ...JSON.parse(fixture("gog/library-page-1.json")),
        pages: 2,
      }),
      "application/hal+json",
    ),
  "games/stats?page=2": () => json("gog/library-page-last.json"),
  "/wishlist": () => typed(fixture("gog/wishlist-page.html"), "text/html"),
  public_wishlist: () => json("gog/wishlist-search-page-2.json"),
};

const FEED = () =>
  typed(fixture("letterboxd/rss-filmfan_demo.xml"), "application/rss+xml");

function setup(
  routes: Record<string, () => Response>,
  env: Record<string, string> = ENV,
) {
  const fake = replay(routes);
  const services: InspectServices = {
    cache: memoryCache(),
    queues: new ProviderQueues(),
    providers: [],
    matchCache: memoryCache(),
    ...offlineLookups,
    tmdb: createTmdbClient({ env: {}, fetch: fake.fetch }),
    igdb: createIgdbClient({ env: {}, fetch: fake.fetch }),
    steam: createSteamSources({ fetch: fake.fetch, env }),
    gog: createGogSources({ fetch: fake.fetch }),
    openLibrary: createOpenLibrarySources({
      client: createOpenLibraryClient({
        queues: new ProviderQueues(),
        fetch: fake.fetch,
      }),
    }),
    letterboxd: createLetterboxdSources({ fetch: fake.fetch }),
  };
  return { services, urls: fake.urls };
}

async function inspected(
  request: InspectRequest,
  services: InspectServices,
): Promise<Inspection> {
  const result = await inspect(request, services, ENV);
  if (isInspectRefusal(result)) throw new Error(result.error);
  const text = JSON.stringify(result);
  for (const secret of Object.values(ENV)) expect(text).not.toContain(secret);
  expect(text).not.toContain("session=1");
  return result;
}

function sections(inspection: Inspection): readonly SourceKindInspection[] {
  if (inspection.result.target !== "source") throw new Error("Not a Source");
  return inspection.result.kinds;
}

const jsonBlocks = (inspection: Inspection) =>
  inspection.metadata.filter((block) => block.kind === "json");

describe("inspect: a Steam profile", () => {
  const url = "https://steamcommunity.com/id/example-player/";

  it("resolves it once, then reads the wishlist and the library", async () => {
    const log = vi.spyOn(console, "log");
    const error = vi.spyOn(console, "error");
    const { services, urls } = setup(STEAM_ROUTES);
    const inspection = await inspected({ url }, services);

    expect(sections(inspection)).toMatchObject([
      {
        kind: "steam-wishlist",
        delivered: 5,
        rows: expect.arrayContaining([
          {
            itemUrl: "https://store.steampowered.com/app/620/",
            row: expect.objectContaining({ appid: 620, priority: 2 }),
          },
        ]),
      },
      { kind: "steam-library", delivered: 4 },
    ]);
    expect(inspection.routing).toEqual({
      url,
      normalizedUrl: "https://steamcommunity.com/id/example-player",
      key: "url:steamcommunity.com/id/example-player",
      sourceKinds: ["steam-wishlist", "steam-library"],
    });
    expect(inspection.summary).toMatchObject({
      status: 200,
      challenge: { challenged: false },
    });
    expect(inspection.summary).not.toHaveProperty("provider");
    expect(urls).toHaveLength(4);
    expect(inspection.requests.map((r) => r.sourceKind)).toEqual([
      undefined,
      undefined,
      "steam-wishlist",
      "steam-library",
    ]);
    expect(inspection.requests[0]?.url).toContain("key=%5Bredacted%5D");
    expect(jsonBlocks(inspection).map((b) => b.sourceKind)).toEqual([
      undefined,
      undefined,
      "steam-wishlist",
      "steam-library",
    ]);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("reads only the kind asked for", async () => {
    const { services, urls } = setup(STEAM_ROUTES);
    const inspection = await inspected(
      { url, kind: "steam-library" },
      services,
    );
    expect(sections(inspection).map((s) => s.kind)).toEqual(["steam-library"]);
    expect(urls.some((u) => u.includes("GetWishlist"))).toBe(false);
  });

  it("shows the errors a Pile would for a private profile and a missing key", async () => {
    const { services } = setup(
      { GetWishlist: () => json("steam/get-wishlist-private.json") },
      {},
    );
    const inspection = await inspected(
      { url: `https://steamcommunity.com/profiles/${STEAM_ID}` },
      services,
    );
    expect(sections(inspection)).toEqual([
      {
        kind: "steam-wishlist",
        error: expect.stringContaining("private or empty"),
        rows: [],
      },
      {
        kind: "steam-library",
        error: expect.stringContaining("no STEAM_API_KEY"),
        rows: [],
      },
    ]);
  });

  it("shows an unknown profile's error on both kinds", async () => {
    const { services, urls } = setup({
      ResolveVanityURL: () => json("steam/resolve-vanity-no-match.json"),
    });
    const inspection = await inspected(
      { url: "https://store.steampowered.com/wishlist/id/nobody/" },
      services,
    );
    expect(sections(inspection).map((s) => s.error)).toEqual([
      expect.stringContaining("no profile called"),
      expect.stringContaining("no profile called"),
    ]);
    expect(urls).toHaveLength(1);
  });
});

describe("inspect: a GOG profile", () => {
  const url = `https://www.gog.com/en/u/${GOG_USER}`;

  it("reads every page of the library and the wishlist, with the first rows", async () => {
    const { services, urls } = setup(GOG_ROUTES);
    const inspection = await inspected({ url }, services);
    const [library, wishlist] = sections(inspection);

    expect(library?.kind).toBe("gog-library");
    expect(library?.delivered).toBe(library?.rows.length);
    expect(library?.rows[0]?.itemUrl).toMatch(
      /^https:\/\/www\.gog\.com\/en\/game\//,
    );
    expect(wishlist?.kind).toBe("gog-wishlist");
    expect(wishlist?.delivered).toBeGreaterThan(0);
    expect(wishlist).not.toHaveProperty("total");
    expect(urls).toHaveLength(4);
    expect(urls[3]).toContain(`/public_wishlist/${GOG_USER_ID}/search`);

    // The wishlist's page gives its head and its one JSON assignment, never its body.
    const page = inspection.metadata.find((block) => block.kind === "page");
    expect(page).toMatchObject({ sourceKind: "gog-wishlist", status: 200 });
    const gogData = jsonBlocks(inspection).find((block) =>
      block.url.endsWith("/wishlist"),
    );
    expect(gogData?.body.text).toContain('"totalProducts"');
    expect(gogData?.body.text).not.toContain("<");
    expect(jsonBlocks(inspection)).toHaveLength(4);
  });

  it("answers only the first rows, and gives a pack's games their own links", async () => {
    // Made-up games, the last two sold in one pack.
    const count = MAX_INSPECTION_ROWS + 5;
    const items = Array.from({ length: count }, (_, i) => ({
      game: {
        id: String(i + 1),
        url: `/en/game/${i < 2 ? "a_pack" : `game_${i}`}`,
        title: `Game ${i}`,
      },
    }));
    const { services } = setup({
      "games/stats": () =>
        typed(
          JSON.stringify({ pages: 1, _embedded: { items } }),
          "application/json",
        ),
    });
    const inspection = await inspected({ url, kind: "gog-library" }, services);
    const [library] = sections(inspection);
    expect(library?.delivered).toBe(count);
    expect(library?.rows).toHaveLength(MAX_INSPECTION_ROWS);
    expect(library?.rows[0]?.itemUrl).toBe(
      "https://www.gog.com/en/game/a_pack#product=1",
    );
    expect(library?.rows[2]?.itemUrl).toBe(
      "https://www.gog.com/en/game/game_2",
    );
  });

  it("answers GOG's total when the later pages fail", async () => {
    const { services } = setup({
      ...GOG_ROUTES,
      public_wishlist: () => typed("{}", "application/json", 500),
    });
    const inspection = await inspected({ url, kind: "gog-wishlist" }, services);
    expect(sections(inspection)[0]?.total).toBe(156);
  });

  it("shows the error a Pile would for a profile GOG doesn't show", async () => {
    const { services } = setup({});
    const inspection = await inspected({ url }, services);
    expect(sections(inspection).map((s) => s.error)).toEqual([
      expect.stringContaining("no public profile"),
      expect.stringContaining("no public wishlist"),
    ]);
    expect(inspection.summary.status).toBe(404);
  });

  it("flags a bot wall in the way, by its page", async () => {
    const wall = () =>
      typed("<title>Just a moment...</title>", "text/html", 403);
    const { services } = setup({ "gog.com": wall });
    const inspection = await inspected({ url, kind: "gog-library" }, services);
    expect(inspection.requests[0]?.title).toBe("Just a moment...");
    expect(inspection.summary.challenge.marks.map((m) => m.rule)).toEqual([
      "blocking-status",
      "cloudflare-title",
    ]);
  });
});

describe("inspect: a Letterboxd link", () => {
  it("reads a link without its scheme, the member's name as written", async () => {
    const { services, urls } = setup({ "/rss/": FEED });
    const url = "letterboxd.com/FilmFan_Demo";
    const inspection = await inspected({ url }, services);
    expect(urls).toEqual(["https://letterboxd.com/FilmFan_Demo/rss/"]);
    expect(inspection.routing.key).toBeDefined();
  });

  it("says when an error isn't one a Pile would show", async () => {
    const { services } = setup({});
    const inspection = await inspected(
      { url: "https://letterboxd.com/filmfan_demo/" },
      {
        ...services,
        letterboxd: { diary: () => Promise.reject(new TypeError("a bug")) },
      },
    );
    expect(sections(inspection)[0]?.error).toBe(
      "Unexpected error in sortpile: a bug",
    );
  });

  it("reads a member's diary feed, and keeps its raw text", async () => {
    const { services, urls } = setup({ "/rss/": FEED });
    const inspection = await inspected(
      { url: "https://letterboxd.com/filmfan_demo/films/" },
      services,
    );
    const [diary] = sections(inspection);
    expect(urls).toEqual(["https://letterboxd.com/filmfan_demo/rss/"]);
    expect(diary?.kind).toBe("letterboxd-diary");
    expect(diary?.rows[0]?.itemUrl).toMatch(
      /^https:\/\/letterboxd\.com\/film\//,
    );
    expect(jsonBlocks(inspection)[0]?.body.text).toContain("<rss");
  });

  it.each([
    "https://letterboxd.com/filmfan_demo/watchlist/",
    "https://letterboxd.com/filmfan_demo/list/favourites/",
  ])("fetches nothing for %s", async (url) => {
    const { services, urls } = setup({ "/rss/": FEED });
    const inspection = await inspected({ url }, services);
    expect(sections(inspection)).toEqual([
      { kind: "letterboxd-zip", error: LETTERBOXD_EXPORT_ONLY, rows: [] },
    ]);
    expect(urls).toEqual([]);
    expect(inspection.requests).toEqual([]);
  });
});

describe("inspect: an Open Library reading log", () => {
  const LOG = { "/people/": () => json("openlibrary/reading-log.json") };

  it.each([
    ["https://openlibrary.org/people/Book-Fan", "want-to-read"],
    ["openlibrary.org/people/Book-Fan/books/already-read", "already-read"],
  ])("reads the shelf of %s", async (url, shelf) => {
    const { services, urls } = setup(LOG);
    const inspection = await inspected({ url }, services);
    expect(sections(inspection)).toMatchObject([
      {
        kind: "openlibrary-shelf",
        delivered: 2,
        rows: [
          {
            itemUrl: "https://openlibrary.org/works/OL893414W",
            row: { title: "Dune" },
          },
          { itemUrl: "https://openlibrary.org/works/OL103123W" },
        ],
      },
    ]);
    expect(urls).toEqual([
      `https://openlibrary.org/people/Book-Fan/books/${shelf}.json?page=1`,
    ]);
    expect(inspection.requests).toMatchObject([
      { sourceKind: "openlibrary-shelf", status: 200 },
    ]);
    expect(jsonBlocks(inspection)).toHaveLength(1);
  });

  it("shows the error a Pile would for a private one", async () => {
    const { services } = setup({
      "/people/": () =>
        typed(
          fixture("openlibrary/reading-log-private.json"),
          "application/json",
          403,
        ),
    });
    const inspection = await inspected(
      { url: "https://openlibrary.org/people/book-fan" },
      services,
    );
    expect(sections(inspection)).toMatchObject([
      { error: expect.stringContaining("is private") },
    ]);
  });
});

describe("inspect: a kind the link doesn't have", () => {
  it.each([
    ["https://letterboxd.com/filmfan_demo/", "gog-library"],
    ["https://example.com/", "steam-wishlist"],
  ] as const)("refuses %s as %s, fetching nothing", async (url, kind) => {
    const { services, urls } = setup({});
    expect(await inspect({ url, kind }, services, ENV)).toMatchObject({
      status: 400,
    });
    expect(urls).toEqual([]);
  });
});

describe("recordingSourceFetch", () => {
  it("records why an answer broke off, with what came", async () => {
    const recorder = new Recorder();
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (pulls++ === 0) controller.enqueue(new TextEncoder().encode("abc"));
        else {
          // Later than the first chunk, or the stream drops it unread.
          await new Promise((resolve) => setTimeout(resolve));
          controller.error(new Error("reset"));
        }
      },
    });
    const fetchFn = recordingSourceFetch(async () => new Response(body));
    const response = await withRecorder(recorder, () =>
      fetchFn("https://api.example/x"),
    );
    await expect(response.text()).rejects.toThrow("reset");
    expect(recorder.requests[0]).toMatchObject({
      status: 200,
      bytes: 3,
      truncated: true,
      error: "reset",
    });
  });

  it("records only the start of an endless answer, and leaves it whole for the Source", async () => {
    const size = MAX_SOURCE_RECORDED_BYTES + 10;
    const recorder = new Recorder();
    const fetchFn = recordingSourceFetch(async () =>
      typed("a".repeat(size), "application/json"),
    );
    const response = await withRecorder(recorder, () =>
      fetchFn("https://api.example/x"),
    );
    expect((await response.text()).length).toBe(size);
    expect(recorder.requests[0]).toMatchObject({
      bytes: MAX_SOURCE_RECORDED_BYTES,
      truncated: true,
    });
  });
});
