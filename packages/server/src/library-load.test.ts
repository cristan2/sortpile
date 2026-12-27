// The web app's own loaders against this server's app, with fake providers: a large library's first load
// and the request limit of SPEC §12.8 together.
import {
  apply,
  emptyState,
  neededCatalogQuery,
  sequentialIds,
  steamAppUrl,
  type CatalogEntry,
  type FetchedPreview,
  type State,
} from "@sortpile/core";
import type { Context } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { fetchCatalogMatches } from "../../web/src/catalog/client.ts";
import { CatalogMatcher } from "../../web/src/catalog/matcher.ts";
import { fetchPreviews } from "../../web/src/previews/client.ts";
import { PreviewLoader } from "../../web/src/previews/loader.ts";
import { offlineLookups } from "../test/offline-lookups.ts";
import { createApp } from "./app.ts";
import { MetadataCache } from "./cache.ts";
import type { CachedMatch } from "./catalog.ts";
import { RequestLimiter } from "./limiter.ts";
import type { Provider } from "./providers/provider.ts";
import { createTmdbClient } from "./providers/tmdb/client.ts";
import { ProviderQueues } from "./queue.ts";
import { createGogSources } from "./sources/gog.ts";
import { createLetterboxdSources } from "./sources/letterboxd.ts";
import { createSteamSources } from "./sources/steam.ts";

const GAMES = 2000;

/** Answers at once, so the web app asks as fast as it ever could. */
const steam: Provider = {
  name: "steam",
  maxBatch: 200,
  handles: (key) => key.startsWith("steam:"),
  fetchMany: async (keys) =>
    new Map(
      keys.map((key) => [
        key,
        { title: key, site: "Steam", fetchedAt: Date.now() },
      ]),
    ),
};

const NO_LIMIT = { concurrency: 4, minIntervalMs: 0 };
const offline = () => Promise.reject(new Error("offline"));

afterEach(() => void vi.unstubAllGlobals());

/** A State holding a Steam library of `GAMES` games, none with a preview. */
function library(): State {
  return apply(
    emptyState(),
    {
      kind: "addSource",
      source: {
        kind: "steam-library",
        name: "Steam library",
        config: {},
        type: "game",
        useSharedMetadata: true,
      },
      rows: Array.from({ length: GAMES }, (_, i) => ({
        targetUrl: steamAppUrl(i + 1),
      })),
    },
    { newId: sequentialIds(), now: () => 1 },
  ).state;
}

/** Loads the library against an empty cache under `limiter`, and counts the answers by status. */
async function load(limiter: RequestLimiter<Context>) {
  const app = createApp(
    {
      cache: new MetadataCache<FetchedPreview>({ path: ":memory:" }),
      matchCache: new MetadataCache<CachedMatch>({ path: ":memory:" }),
      timesCache: new MetadataCache<never>({ path: ":memory:" }),
      queues: new ProviderQueues({
        steam: NO_LIMIT,
        igdb: NO_LIMIT,
        tmdb: NO_LIMIT,
        wikidata: NO_LIMIT,
        letterboxd: NO_LIMIT,
        itad: NO_LIMIT,
        gog: NO_LIMIT,
        openlibrary: NO_LIMIT,
        generic: NO_LIMIT,
      }),
      providers: [steam],
      steam: createSteamSources({ fetch: offline, env: {} }),
      letterboxd: createLetterboxdSources({ fetch: offline }),
      gog: createGogSources({ fetch: offline }),
      ...offlineLookups,
      tmdb: createTmdbClient({ env: {}, fetch: offline }),
      igdb: {
        query: async (_endpoint, body) =>
          [...body.matchAll(/"(\d+)"/g)].map(([, uid]) => ({
            uid,
            game: { id: Number(uid), slug: `game-${uid}` },
          })),
      },
    },
    { requestLimiter: limiter },
  );
  const statuses = new Map<number, number>();
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const response = await app.request(path, init);
    statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
    return response;
  });

  const state = library();
  const previews = new Map<string, FetchedPreview>();
  const entries = new Map<string, CatalogEntry>();
  const loader = new PreviewLoader({
    state: () => state,
    fetch: fetchPreviews,
    country: () => "RO",
    store: (fetched) => fetched.forEach((p, url) => previews.set(url, p)),
  });
  const matcher = new CatalogMatcher({
    state: () => state,
    fetch: fetchCatalogMatches,
    store: (found) => found.forEach((e, key) => entries.set(key, e)),
  });
  expect(
    Object.values(state.items).filter((item) => neededCatalogQuery(item)),
  ).toHaveLength(GAMES);
  await Promise.all([loader.load(), matcher.load()]);
  return { previews, entries, statuses, failures: loader.failures() };
}

it("loads a 2,000-game library without ever reaching the default limit", async () => {
  const { previews, entries, statuses, failures } = await load(
    new RequestLimiter({ person: () => "ana" }),
  );
  expect([...statuses.keys()]).toEqual([200]);
  expect(previews.size).toBe(GAMES);
  expect(entries.size).toBe(GAMES);
  expect(failures.size).toBe(0);
  // Room is left for the person's Sources, and for a second tab's small requests.
  expect(statuses.get(200)).toBeLessThanOrEqual(80);
});

it("fills a 2,000-game library through a limit it reaches, with no failure kept", async () => {
  // The shortest wait a `Retry-After` can ask for is a second.
  const { previews, entries, statuses, failures } = await load(
    new RequestLimiter({
      person: () => "ana",
      maxRequests: 35,
      windowMs: 1000,
    }),
  );
  expect(statuses.get(429)).toBeGreaterThan(0);
  expect(previews.size).toBe(GAMES);
  expect(entries.size).toBe(GAMES);
  expect(failures.size).toBe(0);
});
