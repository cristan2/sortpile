import { createIgdbClient } from "./providers/igdb/client.ts";
import type { Preview, PreviewsResponse } from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  createApp,
  MAX_PREVIEWS_BODY_BYTES,
  type AppServices,
  type AppOptions,
} from "./app.ts";
import { MetadataCache } from "./cache.ts";
import type { CachedMatch } from "./catalog.ts";
import type { Provider } from "./providers/provider.ts";
import { offlineFilmLinks } from "../test/offline-film-links.ts";
import { createTmdbClient } from "./providers/tmdb/client.ts";
import { ProviderQueues } from "./queue.ts";
import { createLetterboxdSources } from "./sources/letterboxd.ts";
import { createGogSources } from "./sources/gog.ts";
import { createSteamSources } from "./sources/steam.ts";

const caches: MetadataCache<unknown>[] = [];
afterEach(() => {
  for (const cache of caches.splice(0)) cache.close();
});

/** Answers every generic key with a preview titled after it. */
const fakeProvider: Provider = {
  name: "generic",
  maxBatch: 1,
  handles: (key) => key.startsWith("url:"),
  fetchMany: async (keys) =>
    new Map(keys.map((key) => [key, { title: key, site: "s", fetchedAt: 1 }])),
};

/** Answers every Steam key with a preview titled after the country it was asked for. */
const fakeCountryProvider: Provider = {
  name: "steam",
  maxBatch: 1,
  handles: (key) => key.startsWith("steam:"),
  countryFor: (requested) => requested ?? "US",
  fetchMany: async (keys, country) =>
    new Map(
      keys.map((key) => [
        key,
        { title: country ?? "", site: "s", fetchedAt: 1 },
      ]),
    ),
};

function app(options: AppOptions = {}) {
  const cache = new MetadataCache<Preview>({ path: ":memory:" });
  const matchCache = new MetadataCache<CachedMatch>({ path: ":memory:" });
  caches.push(cache, matchCache);
  const services: AppServices = {
    cache,
    queues: new ProviderQueues(),
    providers: [fakeProvider, fakeCountryProvider],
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
    matchCache,
    igdb: createIgdbClient({ env: {} }),
    ...offlineFilmLinks,
    tmdb: createTmdbClient({
      env: {},
      fetch: () => Promise.reject(new Error("offline")),
    }),
  };
  return createApp(services, options);
}

function post(body: string) {
  return app().request("/api/previews", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

describe("app", () => {
  it("answers /api/health", async () => {
    const res = await app().request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it.each([
    ["GET", "/api/nope"],
    ["GET", "/api"],
    ["POST", "/api/nope/deeper"],
    ["GET", "/api/previews"],
  ])("answers %s %s with a JSON 404", async (method, path) => {
    const res = await app().request(path, { method });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });
});

/** A request's headers with `credentials`, `user:password`, as HTTP Basic sends them. */
const basic = (credentials: string) => ({
  authorization: `Basic ${Buffer.from(credentials).toString("base64")}`,
});

describe("with a password", () => {
  const password = "made-up-password";
  const paths = ["/", "/assets/index.js", "/api/steam/wishlist", "/api/nope"];

  it.each(paths)("answers %s with a 401 without it", async (path) => {
    for (const headers of [
      {},
      basic("anyone:wrong"),
      basic(`${password}:`),
      { authorization: `Bearer ${password}` },
    ]) {
      const res = await app({ password }).request(path, { headers });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe(
        'Basic realm="sortpile"',
      );
    }
  });

  it.each(paths)("answers %s as without one when it is right", async (path) => {
    const open = await app().request(path);
    for (const username of ["", "anyone"]) {
      const res = await app({ password }).request(path, {
        headers: basic(`${username}:${password}`),
      });
      expect(open.status).not.toBe(401);
      expect(res.status).toBe(open.status);
      expect(await res.text()).toBe(await open.clone().text());
    }
  });

  it("asks for it before a preview", async () => {
    const res = await app({ password }).request("/api/previews", {
      method: "POST",
      body: JSON.stringify({ urls: ["https://example.com/a"] }),
    });
    expect(res.status).toBe(401);
  });

  it("answers /api/health without it", async () => {
    const res = await app({ password }).request("/api/health");
    expect(res.status).toBe(200);
  });
});

describe("POST /api/previews", () => {
  it("answers every URL", async () => {
    const res = await post(
      JSON.stringify({ urls: ["https://example.com/a", "nope"] }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as PreviewsResponse).toEqual({
      previews: {
        "https://example.com/a": {
          title: "url:example.com/a",
          site: "s",
          fetchedAt: 1,
        },
        nope: { error: "Not an http or https URL" },
      },
    });
  });

  it("passes the Store country on to the providers", async () => {
    const url = "https://store.steampowered.com/app/620/";
    const res = await post(JSON.stringify({ urls: [url], country: "RO" }));
    const { previews } = (await res.json()) as PreviewsResponse;
    expect(previews[url]).toMatchObject({ title: "RO" });
  });

  it("refuses a body that isn't JSON", async () => {
    const res = await post("{urls:");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "The body must be JSON" });
  });

  it("refuses a body of the wrong shape", async () => {
    const res = await post(
      JSON.stringify({ urls: Array(501).fill("https://example.com/") }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "At most 500 URLs per request" });
  });

  it("refuses a body over the size limit", async () => {
    const res = await post(
      JSON.stringify({ urls: ["x".repeat(MAX_PREVIEWS_BODY_BYTES)] }),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: "The request body is too large",
    });
  });
});
