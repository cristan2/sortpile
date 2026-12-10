import { readFileSync } from "node:fs";
import type { ApiErrorResponse, LetterboxdDiaryResponse } from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { MetadataCache } from "../cache.ts";
import { USER_AGENT } from "../net/safe-fetch.ts";
import { createTmdbClient } from "../providers/tmdb/client.ts";
import { ProviderQueues } from "../queue.ts";
import { STATUS, SourceError } from "./errors.ts";
import {
  createLetterboxdSources,
  diaryEntries,
  feedUrl,
  filmUrl,
  MAX_FEED_BYTES,
} from "./letterboxd.ts";
import { createSteamSources } from "./steam.ts";

const FEED = readFileSync(
  new URL(
    "../../test/fixtures/letterboxd/rss-filmfan_demo.xml",
    import.meta.url,
  ),
  "utf8",
);

/** A fake Letterboxd that answers every request with `respond`, and records what was asked. */
function fakeLetterboxd(respond: () => Response) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    requests.push({ url: String(input), init });
    return Promise.resolve(respond());
  };
  return { fetch: fetchFn, requests };
}

const rss = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "application/rss+xml;charset=utf-8" },
  });

async function failure(promise: Promise<unknown>): Promise<SourceError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SourceError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("diaryEntries", () => {
  const entries = diaryEntries(FEED);

  it("keeps diary entries only, one per film, in the feed's order", () => {
    expect(entries.map((entry) => entry.title)).toEqual([
      "Arrival",
      "Blade Runner 2049",
      "Mad Max: Fury Road",
      "Sortpile Test Reel",
      "Dune",
      "The World's End",
      "Crouching Tiger, Hidden Dragon",
      "Hot Fuzz",
    ]);
  });

  it("gives each film its page, its year and its TMDB id", () => {
    expect(entries[0]).toEqual({
      title: "Arrival",
      year: 2016,
      url: "https://letterboxd.com/film/arrival-2016/",
      watchedAt: "2026-12-07",
      tmdbId: 329865,
    });
  });

  it("takes a rewatched film's latest watched date, without the member part or the rewatch suffix", () => {
    // Its newest logged entry (`/1/`) was watched on the 3rd; an older one, logged later in the feed, on the 20th of November.
    expect(
      entries.find((entry) => entry.title === "Mad Max: Fury Road"),
    ).toEqual({
      title: "Mad Max: Fury Road",
      year: 2015,
      url: "https://letterboxd.com/film/mad-max-fury-road/",
      watchedAt: "2026-12-03",
      tmdbId: 76341,
    });
    expect(entries.find((entry) => entry.title === "Dune")?.url).toBe(
      "https://letterboxd.com/film/dune-2021/",
    );
  });

  it("decodes the title's entities", () => {
    expect(entries.some((entry) => entry.title === "The World's End")).toBe(
      true,
    );
  });

  it("leaves out the TMDB id of an entry without one", () => {
    const reel = entries.find((entry) => entry.title === "Sortpile Test Reel");
    expect(reel).toBeDefined();
    expect(reel).not.toHaveProperty("tmdbId");
  });

  it("refuses a text that isn't an RSS feed", () => {
    expect(() =>
      diaryEntries("<html><body>Just a moment…</body></html>"),
    ).toThrow(SourceError);
    expect(() => diaryEntries("not xml at all")).toThrow(SourceError);
  });

  it("skips a diary-looking entry with a list link", () => {
    const feed = FEED.replace(
      "https://letterboxd.com/filmfan_demo/film/arrival-2016/",
      "https://letterboxd.com/filmfan_demo/list/arrival-2016/",
    );
    expect(diaryEntries(feed).map((entry) => entry.title)).not.toContain(
      "Arrival",
    );
  });
});

describe("filmUrl and feedUrl", () => {
  it("reads a film's page from an entry's link", () => {
    expect(filmUrl("https://letterboxd.com/someone/film/heat/")).toBe(
      "https://letterboxd.com/film/heat/",
    );
    expect(filmUrl("https://letterboxd.com/someone/film/heat/2/")).toBe(
      "https://letterboxd.com/film/heat/",
    );
    expect(
      filmUrl("https://letterboxd.com/someone/list/heat/"),
    ).toBeUndefined();
    expect(filmUrl("https://example.com/someone/film/heat/")).toBeUndefined();
  });

  it("refuses a bad username before any request", () => {
    expect(feedUrl(" filmfan_demo ")).toBe(
      "https://letterboxd.com/filmfan_demo/rss/",
    );
    for (const bad of ["", "../rss", "a b", "name/rss", "é"])
      expect(() => feedUrl(bad)).toThrow(SourceError);
  });
});

describe("createLetterboxdSources", () => {
  it("fetches the member's feed with sortpile's User-Agent", async () => {
    const letterboxd = fakeLetterboxd(() => rss(FEED));
    const diary =
      await createLetterboxdSources(letterboxd).diary("filmfan_demo");
    expect(diary.items).toHaveLength(8);
    expect(letterboxd.requests).toHaveLength(1);
    const [request] = letterboxd.requests;
    expect(request?.url).toBe("https://letterboxd.com/filmfan_demo/rss/");
    expect(new Headers(request?.init?.headers).get("user-agent")).toBe(
      USER_AGENT,
    );
    expect(request?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("answers a bad username with a 400, asking nothing of Letterboxd", async () => {
    const letterboxd = fakeLetterboxd(() => rss(FEED));
    const error = await failure(
      createLetterboxdSources(letterboxd).diary("../x"),
    );
    expect(error.status).toBe(STATUS.badRequest);
    expect(letterboxd.requests).toHaveLength(0);
  });

  it("answers an unknown member with a 404", async () => {
    const error = await failure(
      createLetterboxdSources(
        fakeLetterboxd(
          () => new Response("<html>Not found</html>", { status: 404 }),
        ),
      ).diary("nobody_here"),
    );
    expect(error.status).toBe(STATUS.notFound);
    expect(error.message).toContain("nobody_here");
  });

  it("answers a refusal, a feed that isn't XML, or no answer with a 502", async () => {
    const cases: (() => Promise<Response>)[] = [
      // Letterboxd's Cloudflare challenge (F1 §3).
      () =>
        Promise.resolve(
          new Response("<html>challenge</html>", { status: 403 }),
        ),
      () => Promise.resolve(new Response("<html>Just a moment</html>")),
      () => Promise.reject(new Error("offline")),
    ];
    for (const respond of cases) {
      const error = await failure(
        createLetterboxdSources({ fetch: () => respond() }).diary(
          "filmfan_demo",
        ),
      );
      expect(error.status).toBe(STATUS.badGateway);
    }
  });

  it("answers a feed over the size bound with a 502, and stops its download", async () => {
    let cancelled = false;
    const chunk = new Uint8Array(MAX_FEED_BYTES / 2 + 1);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const error = await failure(
      createLetterboxdSources({
        fetch: () => Promise.resolve(new Response(body)),
      }).diary("filmfan_demo"),
    );
    expect(error.status).toBe(STATUS.badGateway);
    expect(cancelled).toBe(true);
  });
});

describe("GET /api/letterboxd/diary", () => {
  const caches: MetadataCache<never>[] = [];
  afterEach(() => {
    for (const cache of caches.splice(0)) cache.close();
  });
  function app(fetchFn: typeof fetch) {
    const cache = new MetadataCache<never>({ path: ":memory:" });
    const matchCache = new MetadataCache<never>({ path: ":memory:" });
    caches.push(cache, matchCache);
    return createApp({
      cache,
      queues: new ProviderQueues(),
      providers: [],
      steam: createSteamSources({ fetch: fetchFn, env: {} }),
      letterboxd: createLetterboxdSources({ fetch: fetchFn }),
      matchCache,
      tmdb: createTmdbClient({
        env: {},
        fetch: () => Promise.reject(new Error("offline")),
      }),
    });
  }

  it("answers the diary's entries, and never lets them be cached", async () => {
    const letterboxd = fakeLetterboxd(() => rss(FEED));
    const server = app(letterboxd.fetch);
    for (let i = 0; i < 2; i++) {
      const response = await server.request(
        "/api/letterboxd/diary?user=filmfan_demo",
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = (await response.json()) as LetterboxdDiaryResponse;
      expect(body.items[0]?.title).toBe("Arrival");
    }
    // Asked twice: the server keeps no copy (ADR 0002).
    expect(letterboxd.requests).toHaveLength(2);
  });

  it("answers a failure's message with its status", async () => {
    const response = await app(fakeLetterboxd(() => rss(FEED)).fetch).request(
      "/api/letterboxd/diary?user=a%20b",
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as ApiErrorResponse).error).toContain(
      "username",
    );
  });
});
