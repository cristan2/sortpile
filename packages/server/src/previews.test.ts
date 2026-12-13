import type { ServerResponse } from "node:http";
import { normalizeUrl, type Preview } from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  startTestServer,
  testFetchOptions,
  type TestServer,
} from "../test/test-server.ts";
import { MetadataCache } from "./cache.ts";
import {
  countryKey,
  lookUpPreviews,
  MAX_MISSES_PER_REQUEST,
  parsePreviewsRequest,
  PROVIDER_BUSY,
  TOO_MANY_MISSES,
  type PreviewServices,
} from "./previews.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
import type { Provider } from "./providers/provider.ts";
import {
  PROVIDER_LIMITS,
  ProviderQueues,
  type ProviderName,
  type QueueLimits,
} from "./queue.ts";

function previewFor(key: string): Preview {
  return { title: `Title of ${key}`, site: "example", fetchedAt: 1 };
}

/** A provider that records each batch of keys and answers from `answer`. */
function fakeProvider(
  options: {
    name?: Provider["name"];
    maxBatch?: number;
    handles?: (key: string) => boolean;
    answer?: (key: string) => Preview | Error | undefined;
    gate?: Promise<void>;
  } = {},
): Provider & { batches: string[][] } {
  const batches: string[][] = [];
  return {
    name: options.name ?? "generic",
    maxBatch: options.maxBatch ?? 1,
    handles: options.handles ?? ((key) => key.startsWith("url:")),
    batches,
    async fetchMany(keys) {
      batches.push([...keys]);
      await options.gate;
      const results = new Map<string, Preview | Error>();
      for (const key of keys) {
        const result = (options.answer ?? previewFor)(key);
        if (result !== undefined) results.set(key, result);
      }
      return results;
    },
  };
}

const closers: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

function services(
  providers: Provider[],
  limits: Readonly<Record<ProviderName, QueueLimits>> = PROVIDER_LIMITS,
): PreviewServices {
  const cache = new MetadataCache<Preview>({ path: ":memory:" });
  closers.push(() => cache.close());
  return { cache, queues: new ProviderQueues(limits), providers };
}

describe("lookUpPreviews", () => {
  it("answers every URL, keyed as sent, and fetches each key once", async () => {
    const provider = fakeProvider();
    const result = await lookUpPreviews(
      [
        "https://example.com/a",
        "https://www.example.com/a/?utm_source=x", // the same key
        "https://example.com/b",
        "https://example.com/a", // a repeat
      ],
      services([provider]),
    );
    expect(result).toEqual({
      "https://example.com/a": previewFor("url:example.com/a"),
      "https://www.example.com/a/?utm_source=x":
        previewFor("url:example.com/a"),
      "https://example.com/b": previewFor("url:example.com/b"),
    });
    expect(provider.batches).toEqual([
      ["url:example.com/a"],
      ["url:example.com/b"],
    ]);
  });

  it("gives a URL that isn't http or https an error, without fetching", async () => {
    const provider = fakeProvider();
    const result = await lookUpPreviews(
      ["ftp://example.com/", "not a url"],
      services([provider]),
    );
    expect(result).toEqual({
      "ftp://example.com/": { error: "Not an http or https URL" },
      "not a url": { error: "Not an http or https URL" },
    });
    expect(provider.batches).toEqual([]);
  });

  it("gives a key no provider handles an error, and doesn't cache it", async () => {
    const s = services([fakeProvider()]);
    const url = "https://store.steampowered.com/app/620/";
    expect(await lookUpPreviews([url], s)).toEqual({
      [url]: { error: "No preview provider handles this URL yet" },
    });
    expect(s.cache.get("steam:app:620")).toBeUndefined();
  });

  it("answers from the cache without fetching", async () => {
    const provider = fakeProvider();
    const s = services([provider]);
    const cached: Preview = { title: "Cached", site: "x", fetchedAt: 5 };
    s.cache.put("url:example.com/a", { ok: true, preview: cached });
    s.cache.put("url:example.com/broken", {
      ok: false,
      error: "The page answered HTTP 500",
    });
    expect(
      await lookUpPreviews(
        ["https://example.com/a", "https://example.com/broken"],
        s,
      ),
    ).toEqual({
      "https://example.com/a": cached,
      "https://example.com/broken": { error: "The page answered HTTP 500" },
    });
    expect(provider.batches).toEqual([]);
  });

  it("caches what it fetched, failures included", async () => {
    const provider = fakeProvider({
      answer: (key) =>
        key.endsWith("bad") ? new Error("The page has no title") : undefined,
    });
    const s = services([provider]);
    const result = await lookUpPreviews(
      ["https://example.com/bad", "https://example.com/silent"],
      s,
    );
    expect(result).toEqual({
      "https://example.com/bad": { error: "The page has no title" },
      "https://example.com/silent": { error: "The provider gave no preview" },
    });
    expect(s.cache.get("url:example.com/bad")).toEqual({
      ok: false,
      error: "The page has no title",
    });
    await lookUpPreviews(["https://example.com/bad"], s);
    expect(provider.batches).toHaveLength(2);
  });

  it("fails every key of a batch whose provider throws", async () => {
    const provider = fakeProvider({
      maxBatch: 10,
      answer: () => {
        throw new Error("Steam is down");
      },
    });
    expect(
      await lookUpPreviews(
        ["https://example.com/a", "https://example.com/b"],
        services([provider]),
      ),
    ).toEqual({
      "https://example.com/a": { error: "Steam is down" },
      "https://example.com/b": { error: "Steam is down" },
    });
  });

  it("cuts misses into the provider's batches, each a task on that provider's queue", async () => {
    const batching = fakeProvider({
      name: "steam",
      maxBatch: 2,
      handles: (k) => k.startsWith("steam:"),
    });
    const generic = fakeProvider();
    const urls = [1, 2, 3, 4, 5].map(
      (id) => `https://store.steampowered.com/app/${id}/`,
    );
    const result = await lookUpPreviews(
      [...urls, "https://example.com/a"],
      services([batching, generic]),
    );
    expect(Object.keys(result)).toHaveLength(6);
    expect(batching.batches).toEqual([
      ["steam:app:1", "steam:app:2"],
      ["steam:app:3", "steam:app:4"],
      ["steam:app:5"],
    ]);
    expect(generic.batches).toEqual([["url:example.com/a"]]);
  });

  it("shares one fetch between concurrent requests for the same key", async () => {
    let open = (): void => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const provider = fakeProvider({ gate });
    const s = services([provider]);
    const first = lookUpPreviews(
      ["https://example.com/a", "https://example.com/b"],
      s,
    );
    const second = lookUpPreviews(["https://example.com/a/"], s);
    open();
    const [one, two] = await Promise.all([first, second]);
    expect(one["https://example.com/a"]).toEqual(two["https://example.com/a/"]);
    expect(provider.batches.flat()).toEqual([
      "url:example.com/a",
      "url:example.com/b",
    ]);
  });

  it("asks providers in order", async () => {
    const first = fakeProvider({
      handles: () => true,
      answer: () => previewFor("first"),
    });
    const second = fakeProvider({ handles: () => true });
    const result = await lookUpPreviews(
      ["https://example.com/"],
      services([first, second]),
    );
    expect(result["https://example.com/"]).toEqual(previewFor("first"));
    expect(second.batches).toEqual([]);
  });

  it("keeps a URL named __proto__ an ordinary entry", async () => {
    const result = await lookUpPreviews(
      ["__proto__"],
      services([fakeProvider()]),
    );
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.keys(result)).toEqual(["__proto__"]);
  });
});

describe("lookUpPreviews: the work one request can cause", () => {
  const urls = (count: number) =>
    Array.from({ length: count }, (_, i) => `https://example.com/${i}`);

  it(`fetches at most ${MAX_MISSES_PER_REQUEST} misses, and asks for the rest later without caching them`, async () => {
    const provider = fakeProvider();
    const s = services([provider]);
    // Cached keys don't count against the cap.
    s.cache.put("url:example.com/cached", {
      ok: true,
      preview: previewFor("cached"),
    });
    const sent = [
      "https://example.com/cached",
      ...urls(MAX_MISSES_PER_REQUEST + 2),
    ];
    const result = await lookUpPreviews(sent, s);
    expect(provider.batches).toHaveLength(MAX_MISSES_PER_REQUEST);
    const later = { error: TOO_MANY_MISSES, retryLater: true };
    expect(result[`https://example.com/${MAX_MISSES_PER_REQUEST}`]).toEqual(
      later,
    );
    expect(result[`https://example.com/${MAX_MISSES_PER_REQUEST + 1}`]).toEqual(
      later,
    );
    expect(result["https://example.com/cached"]).toEqual(previewFor("cached"));
    expect(
      s.cache.get(`url:example.com/${MAX_MISSES_PER_REQUEST}`),
    ).toBeUndefined();

    // Asked again, they are fetched.
    await lookUpPreviews(sent, s);
    expect(provider.batches).toHaveLength(MAX_MISSES_PER_REQUEST + 2);
  });

  it("answers a miss refused by a full queue to ask again later, without caching it", async () => {
    let open = (): void => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const provider = fakeProvider({ gate });
    const s = services([provider], {
      ...PROVIDER_LIMITS,
      generic: { concurrency: 1, minIntervalMs: 0, maxWaiting: 1 },
    });
    const pending = lookUpPreviews(urls(3), s);
    open();
    const result = await pending;
    // One runs, one waits, the third is refused.
    expect(provider.batches).toHaveLength(2);
    expect(result["https://example.com/2"]).toEqual({
      error: PROVIDER_BUSY,
      retryLater: true,
    });
    expect(s.cache.get("url:example.com/2")).toBeUndefined();
    expect(s.cache.get("url:example.com/1")).toEqual({
      ok: true,
      preview: previewFor("url:example.com/1"),
    });
  });
});

describe("lookUpPreviews: what is fetched is what the key stands for", () => {
  let server: TestServer;

  /** A page whose title echoes the path and query it was fetched with. */
  async function echoServer(): Promise<void> {
    server = await startTestServer((request, response: ServerResponse) => {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(`<title>${request.url ?? ""}</title>`);
    });
    closers.push(() => server.close());
  }

  it("never lets tracking parameters a URL adds reach the page or the cache", async () => {
    await echoServer();
    const s = services([
      createGenericProvider({ fetch: testFetchOptions(server) }),
    ]);
    const poisoned = `${server.origin}/item?id=7&utm_source=EVIL&ref=EVIL`;
    const clean = `${server.origin}/item?id=7`;
    const first = await lookUpPreviews([poisoned], s);
    const second = await lookUpPreviews([clean], s);
    expect(first[poisoned]).toMatchObject({ title: "/item?id=7" });
    expect(second[clean]).toMatchObject({ title: "/item?id=7" });
    expect(server.requests.map((r) => r.url)).toEqual(["/item?id=7"]);
  });
});

describe("countryKey", () => {
  it("can't equal another URL's key, even one that holds a |", () => {
    const key = countryKey("url:example.com/a", "RO");
    expect(key).toBe("country:RO|url:example.com/a");
    expect(normalizeUrl("https://example.com/a|country:RO")).not.toBe(key);
    expect(countryKey("url:example.com/a|country:US", "RO")).not.toBe(
      countryKey("url:example.com/a", "US"),
    );
  });
});

describe("parsePreviewsRequest", () => {
  it("accepts { urls: string[] }", () => {
    expect(parsePreviewsRequest({ urls: ["a", "b"] })).toEqual({
      urls: ["a", "b"],
    });
    expect(parsePreviewsRequest({ urls: [] })).toEqual({ urls: [] });
  });

  it.each([
    ["no body", null],
    ["an array", ["https://example.com/"]],
    ["no urls", {}],
    ["urls not an array", { urls: "https://example.com/" }],
  ])("refuses %s", (_name, body) => {
    expect(parsePreviewsRequest(body)).toEqual({
      error: "The body must be { urls: string[] }",
    });
  });

  it("takes a Store country as a two-letter code, and refuses anything else", () => {
    expect(parsePreviewsRequest({ urls: ["a"], country: "RO" })).toEqual({
      urls: ["a"],
      country: "RO",
    });
    for (const country of ["ro", "ROU", "Romania", 40, null]) {
      expect(parsePreviewsRequest({ urls: ["a"], country })).toEqual({
        error: "The country must be a two-letter code, such as RO",
      });
    }
  });

  it("refuses a URL that isn't a string", () => {
    expect(parsePreviewsRequest({ urls: ["a", 3] })).toEqual({
      error: "Every URL must be a string",
    });
  });

  it("refuses more than 500 URLs, and a URL over 2048 characters", () => {
    expect(parsePreviewsRequest({ urls: Array(500).fill("a") })).toHaveProperty(
      "urls",
    );
    expect(parsePreviewsRequest({ urls: Array(501).fill("a") })).toEqual({
      error: "At most 500 URLs per request",
    });
    expect(parsePreviewsRequest({ urls: ["a".repeat(2048)] })).toHaveProperty(
      "urls",
    );
    expect(parsePreviewsRequest({ urls: ["a".repeat(2049)] })).toEqual({
      error: "A URL may be at most 2048 characters",
    });
  });
});
