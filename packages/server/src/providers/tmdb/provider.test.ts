import { readFileSync } from "node:fs";
import type { FetchedPreview } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { MetadataCache, UncachedError } from "../../cache.ts";
import { lookUpPreviews } from "../../previews.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "../../queue.ts";
import type { Provider } from "../provider.ts";
import {
  createTmdbProvider,
  NO_SUCH_FILM,
  NO_TOKEN,
  TMDB_LANGUAGE,
  TMDB_MIN_VOTE_COUNT,
  TOKEN_REFUSED,
  type TmdbProviderOptions,
} from "./provider.ts";

const NOW = 1_700_000_000_000;
const TOKEN = "test-token-not-real";
const FIXTURES = new URL("../../../test/fixtures/tmdb/", import.meta.url);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8"));
}

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface Call {
  readonly url: URL;
  readonly authorization: string | null;
}

interface FakeTmdb {
  readonly fetch: typeof fetch;
  readonly calls: Call[];
}

/**
 * Replays the fixtures: `GET /3/movie/{id}` answers `movie-<id>.json`, or TMDB's 404 when there is
 * none. Any other bearer token than `TOKEN` gets TMDB's 401. `override` replaces every answer.
 */
function fakeTmdb(override?: () => Response | Promise<Response>): FakeTmdb {
  const tmdb: FakeTmdb = {
    calls: [],
    fetch: (input, init) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      const authorization = new Headers(init?.headers).get("authorization");
      tmdb.calls.push({ url, authorization });
      if (override) return Promise.resolve(override());
      if (authorization !== `Bearer ${TOKEN}`) {
        return Promise.resolve(answer(fixture("movie-unauthorized.json"), 401));
      }
      const id = /^\/3\/movie\/(\d+)$/.exec(url.pathname)?.[1];
      try {
        return Promise.resolve(answer(fixture(`movie-${id}.json`)));
      } catch {
        return Promise.resolve(answer(fixture("movie-not-found.json"), 404));
      }
    },
  };
  return tmdb;
}

function provider(tmdb: FakeTmdb, options: Partial<TmdbProviderOptions> = {}) {
  return createTmdbProvider({
    env: { TMDB_TOKEN: TOKEN },
    fetch: tmdb.fetch,
    now: () => NOW,
    ...options,
  });
}

async function fetchOne(
  key: string,
  tmdb = fakeTmdb(),
  options: Partial<TmdbProviderOptions> = {},
) {
  return (await provider(tmdb, options).fetchMany([key])).get(key);
}

describe("the TMDB provider", () => {
  it("handles only TMDB film keys", () => {
    const tmdb = provider(fakeTmdb());
    expect(tmdb.handles("tmdb:movie:603")).toBe(true);
    expect(tmdb.handles("tmdb:movie:abc")).toBe(false);
    expect(tmdb.handles("tmdb:tv:1399")).toBe(false);
    expect(tmdb.handles("steam:app:620")).toBe(false);
  });

  it("fetches one film per task, on the tmdb queue", () => {
    const tmdb = provider(fakeTmdb());
    expect(tmdb.name).toBe("tmdb");
    expect(tmdb.maxBatch).toBe(1);
  });

  it("maps a film to a preview with its genres as Provider tags", async () => {
    const tmdb = fakeTmdb();
    expect(await fetchOne("tmdb:movie:603", tmdb)).toEqual({
      title: "The Matrix",
      site: "TMDB",
      imageUrl:
        "https://image.tmdb.org/t/p/w342/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg",
      rating: 82,
      releaseDate: "1999-03-31",
      runtime: 136,
      description:
        "Set in the 22nd century, The Matrix tells the story of a computer hacker who joins a group of underground insurgents fighting the vast and powerful computers who now rule the earth.",
      fetchedAt: NOW,
      providerTags: ["Action", "Science Fiction"],
    });
  });

  it("asks for the film by id, in one language, with the token as a bearer token", async () => {
    const tmdb = fakeTmdb();
    await fetchOne("tmdb:movie:603", tmdb);
    const call = tmdb.calls[0];
    expect(call?.url.origin + (call?.url.pathname ?? "")).toBe(
      "https://api.themoviedb.org/3/movie/603",
    );
    expect(call?.url.searchParams.get("language")).toBe(TMDB_LANGUAGE);
    expect(call?.authorization).toBe(`Bearer ${TOKEN}`);
    // The token travels only in the header, never in the URL.
    expect(call?.url.href).not.toContain(TOKEN);
  });

  it("rounds the rating to a whole number out of 100", async () => {
    const preview = (await fetchOne("tmdb:movie:27205")) as FetchedPreview;
    expect(preview.rating).toBe(84);
  });

  it("gives no rating below the minimum vote count, and leaves out what TMDB doesn't give", async () => {
    // The invented film has 3 votes, no poster, no overview, no release date and no genres.
    expect(TMDB_MIN_VOTE_COUNT).toBeGreaterThan(3);
    expect(await fetchOne("tmdb:movie:999999901")).toEqual({
      title: "Invented Short Film",
      site: "TMDB",
      runtime: 0,
      fetchedAt: NOW,
      providerTags: [],
    });
  });

  it("gives a runtime of 0 when TMDB gives null, none, or no whole number of minutes", async () => {
    for (const runtime of [null, undefined, -1, 90.5]) {
      const tmdb = fakeTmdb(() => answer({ title: "T", runtime }));
      expect(await fetchOne("tmdb:movie:603", tmdb)).toMatchObject({
        runtime: 0,
      });
    }
  });

  it("fails an unknown id with a failure that is cached", async () => {
    const result = await fetchOne("tmdb:movie:1");
    expect(result).toBeInstanceOf(Error);
    expect(result).not.toBeInstanceOf(UncachedError);
    expect((result as Error).message).toBe(NO_SUCH_FILM);
  });

  it("says, uncached, when TMDB refuses the token", async () => {
    const result = await fetchOne("tmdb:movie:603", fakeTmdb(), {
      env: { TMDB_TOKEN: "a-refused-token" },
    });
    expect(result).toBeInstanceOf(UncachedError);
    expect((result as Error).message).toBe(TOKEN_REFUSED);
  });

  it("says, uncached and without asking TMDB, when there is no token", async () => {
    for (const env of [{}, { TMDB_TOKEN: "  " }]) {
      const tmdb = fakeTmdb();
      const result = await fetchOne("tmdb:movie:603", tmdb, { env });
      expect(result).toBeInstanceOf(UncachedError);
      expect((result as Error).message).toBe(NO_TOKEN);
      expect(tmdb.calls).toHaveLength(0);
    }
  });

  it("fails, uncached, when TMDB is down, slow or garbled", async () => {
    const failures: (() => Response | Promise<Response>)[] = [
      () => answer({ status_code: 25 }, 429),
      () => new Response("", { status: 503 }),
      () => new Response("<html>", { status: 200 }),
      () => answer(null),
      () => answer({ id: 603 }),
      () => Promise.reject(new Error(`network down for Bearer ${TOKEN}`)),
    ];
    for (const failure of failures) {
      const result = await fetchOne("tmdb:movie:603", fakeTmdb(failure));
      expect(result).toBeInstanceOf(UncachedError);
      expect((result as Error).message).toMatch(/Ask again later$/);
    }
  });

  it("never puts the token in a message", async () => {
    const answers: (() => Response | Promise<Response>)[] = [
      () => answer(fixture("movie-unauthorized.json"), 401),
      () => answer(fixture("movie-not-found.json"), 404),
      () => new Response("", { status: 500 }),
      () => Promise.reject(new Error(`fetch failed: Bearer ${TOKEN}`)),
    ];
    for (const a of answers) {
      const result = await fetchOne("tmdb:movie:603", fakeTmdb(a));
      expect((result as Error).message).not.toContain(TOKEN);
    }
  });
});

describe("TMDB previews through the endpoint", () => {
  /** Stands for every provider that isn't TMDB's. */
  const otherProvider: Provider = {
    name: "steam",
    maxBatch: 1,
    handles: (key) => key.startsWith("steam:"),
    fetchMany: (keys) =>
      Promise.resolve(
        new Map(
          keys.map((key) => [
            key,
            { title: key, site: "steam", fetchedAt: NOW },
          ]),
        ),
      ),
  };

  function services(env: Record<string, string>, tmdb = fakeTmdb()) {
    return {
      cache: new MetadataCache<FetchedPreview>({
        path: ":memory:",
        now: () => NOW,
      }),
      queues: new ProviderQueues(PROVIDER_LIMITS),
      providers: [provider(tmdb, { env }), otherProvider],
    };
  }

  it("answers a themoviedb.org film URL with its preview, and an unknown one with the cached failure", async () => {
    const tmdb = fakeTmdb();
    const s = services({ TMDB_TOKEN: TOKEN }, tmdb);
    const matrix = "https://www.themoviedb.org/movie/603-the-matrix";
    const unknown = "https://www.themoviedb.org/movie/1";
    const previews = await lookUpPreviews([matrix, unknown], s);
    expect(previews[matrix]).toMatchObject({
      title: "The Matrix",
      site: "TMDB",
    });
    expect(previews[unknown]).toEqual({ error: NO_SUCH_FILM });
    // Both are cached: asking again calls TMDB no more.
    await lookUpPreviews([matrix, unknown], s);
    expect(tmdb.calls).toHaveLength(2);
  });

  it("answers retryLater without a token, caches nothing, and other providers still work", async () => {
    const s = services({});
    const url = "https://www.themoviedb.org/movie/603";
    const steam = "https://store.steampowered.com/app/620/";
    const previews = await lookUpPreviews([url, steam], s);
    expect(previews[url]).toEqual({ error: NO_TOKEN, retryLater: true });
    expect(previews[steam]).toMatchObject({ title: "steam:app:620" });
    expect(s.cache.get("tmdb:movie:603")).toBeUndefined();
  });
});
