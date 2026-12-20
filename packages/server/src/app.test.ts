import { createIgdbClient } from "./providers/igdb/client.ts";
import type { Preview, PreviewsResponse } from "@sortpile/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  MAX_PREVIEWS_BODY_BYTES,
  type AppServices,
  type AppOptions,
} from "./app.ts";
import { MetadataCache } from "./cache.ts";
import type { CachedMatch } from "./catalog.ts";
import { clientAddress, CLIENT_ADDRESS_HEADER } from "./client-address.ts";
import { MAX_API_REQUESTS, RequestLimiter } from "./limiter.ts";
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
  const paths = [
    "/",
    "/welcome",
    "/assets/index.js",
    "/api/steam/wishlist",
    "/api/nope",
  ];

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

describe("the request limit", () => {
  const WINDOW_MS = 60_000;

  function limited(maxRequests = 2, options: AppOptions = {}) {
    let time = 0;
    const requestLimiter = new RequestLimiter({
      person: clientAddress,
      maxRequests,
      windowMs: WINDOW_MS,
      now: () => time,
    });
    const target = app({ ...options, requestLimiter });
    return {
      advance: (ms: number) => (time += ms),
      get: (path: string, address: string, headers = {}) =>
        target.request(path, {
          headers: { [CLIENT_ADDRESS_HEADER]: address, ...headers },
        }),
    };
  }

  it("answers one request too many with a 429 and how long to wait, then answers again", async () => {
    const { get, advance } = limited();
    expect((await get("/api/nope", "203.0.113.1")).status).toBe(404);
    advance(500);
    expect((await get("/api/steam/library", "203.0.113.1")).status).toBe(400);
    const refused = await get("/api/steam/library", "203.0.113.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(await refused.json()).toEqual({
      error: "Too many requests in a short time. Try again in 60 seconds.",
    });
    advance(WINDOW_MS - 1000);
    const soon = await get("/api/nope", "203.0.113.1");
    expect(soon.headers.get("retry-after")).toBe("1");
    expect(await soon.json()).toMatchObject({
      error: expect.stringContaining("1 second."),
    });
    advance(1000);
    expect((await get("/api/nope", "203.0.113.1")).status).toBe(404);
  });

  it("counts each client apart", async () => {
    const { get } = limited(1);
    await get("/api/nope", "203.0.113.1");
    expect((await get("/api/nope", "203.0.113.1")).status).toBe(429);
    expect((await get("/api/nope", "203.0.113.2")).status).toBe(404);
  });

  it("never limits /api/health or the web app's files", async () => {
    const { get } = limited(1);
    await get("/api/nope", "203.0.113.1");
    for (let i = 0; i < 5; i++) {
      expect((await get("/api/health", "203.0.113.1")).status).toBe(200);
      expect((await get("/favicon.svg", "203.0.113.1")).status).not.toBe(429);
    }
  });

  it("counts only requests with the password", async () => {
    const { get } = limited(1, { password: "made-up-password" });
    for (let i = 0; i < 3; i++)
      expect((await get("/api/nope", "203.0.113.1")).status).toBe(401);
    const headers = basic(":made-up-password");
    expect((await get("/api/nope", "203.0.113.1", headers)).status).toBe(404);
    expect((await get("/api/nope", "203.0.113.1", headers)).status).toBe(429);
  });

  it("limits nothing without a limiter", async () => {
    const open = app();
    for (let i = 0; i <= MAX_API_REQUESTS; i++)
      expect((await open.request("/api/nope")).status).toBe(404);
  });
});

describe("an unexpected error", () => {
  it("answers a 500, and logs where it was without quoting it", async () => {
    const secret = "https://example.com/u/somebody";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const requestLimiter = new RequestLimiter<unknown>({
        person: () => {
          throw Object.assign(new TypeError(`Invalid URL\n    at ${secret}`), {
            input: secret,
          });
        },
      });
      const res = await app({ requestLimiter }).request("/api/nope");
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "The sortpile server failed. Try again later.",
      });
      const logged = log.mock.calls.flat().map(String).join("\n");
      expect(logged).toContain("TypeError");
      expect(logged).toContain("app.test.ts");
      expect(logged).not.toContain("somebody");
    } finally {
      log.mockRestore();
    }
  });
});
