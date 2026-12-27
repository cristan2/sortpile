import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import type { Preview } from "@sortpile/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  startTestServer,
  testFetchOptions,
  type TestServer,
} from "../../../test/test-server.ts";
import { MetadataCache } from "../../cache.ts";
import {
  FetchError,
  HOST_REFUSED,
  RefusedUrlError,
  safeFetch,
  type FetchedPage,
  type FetchFailure,
} from "../../net/safe-fetch.ts";
import { lookUpPreviews } from "../../previews.ts";
import { ProviderQueues } from "../../queue.ts";
import { BLOCKED_MESSAGE } from "./page.ts";
import {
  createGenericProvider,
  NO_GOG_PAGE_MESSAGE,
  urlsToTry,
} from "./provider.ts";

const NOW = 1_700_000_000_000;
let routes: Record<string, (response: ServerResponse) => void>;
let server: TestServer;

beforeEach(async () => {
  routes = {};
  server = await startTestServer((request, response) => {
    const route = routes[request.url ?? ""];
    if (route === undefined) response.writeHead(404).end();
    else route(response);
  });
});

afterEach(async () => {
  await server.close();
});

function provider() {
  return createGenericProvider({
    fetch: testFetchOptions(server),
    now: () => NOW,
  });
}

/** The generic key of a path on the test server. */
function key(path: string): string {
  return `url:public.test:${server.port}${path}`;
}

it("never fetches a Goodreads page, not even through a redirect", async () => {
  const fetch = testFetchOptions(server);
  const generic = createGenericProvider({
    fetch,
    // The test server speaks only http.
    fetchPage: (url, options) =>
      safeFetch(
        url.replace("https://public.test", "http://public.test"),
        options,
      ),
  });
  for (const [path, location] of [
    ["/book", "https://www.goodreads.com/book/show/104"],
    ["/dot", "http://goodreads.com./book/show/104"],
  ] as const)
    routes[path] = (response) => response.writeHead(302, { location }).end();
  const keys = [
    "url:goodreads.com/author/show/58",
    "url:m.goodreads.com/book/show/104",
    key("/book"),
    key("/dot"),
  ];
  const previews = await generic.fetchMany(keys);
  for (const key of keys)
    expect(previews.get(key)).toMatchObject({ message: BLOCKED_MESSAGE });
  // Only the test server's own host was ever looked up, so nothing was sent to Goodreads.
  expect(new Set(fetch.resolve.calls)).toEqual(new Set(["public.test"]));
});

describe("urlsToTry", () => {
  it("starts with the canonical https URL, then http, then the same at www.", () => {
    expect(urlsToTry("url:example.com:8443/a?id=3")).toEqual([
      "https://example.com:8443/a?id=3",
      "http://example.com:8443/a?id=3",
      "https://www.example.com:8443/a?id=3",
      "http://www.example.com:8443/a?id=3",
    ]);
  });

  it("adds no www. to an IP address", () => {
    expect(urlsToTry("url:93.184.215.14/a")).toEqual([
      "https://93.184.215.14/a",
      "http://93.184.215.14/a",
    ]);
    expect(urlsToTry("url:[2606:4700::1]")).toEqual([
      "https://[2606:4700::1]/",
      "http://[2606:4700::1]/",
    ]);
  });

  it("gives nothing for a service key", () => {
    expect(urlsToTry("steam:app:620")).toEqual([]);
  });
});

describe("the generic provider", () => {
  it("handles generic keys only", () => {
    expect(provider().handles("url:example.com")).toBe(true);
    expect(provider().handles("steam:app:620")).toBe(false);
  });

  it("gives each key its page's preview, or the canonical attempt's error", async () => {
    routes["/a"] = (response) => {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end('<title>A</title><meta property="og:image" content="cover.png">');
    };
    routes["/image"] = (response) => {
      response.writeHead(200, { "content-type": "image/png" }).end("PNG");
    };
    const results = await provider().fetchMany([
      key("/a"),
      key("/image"),
      "url:127.0.0.2",
    ]);
    // The test server speaks http only, so the page comes from the http fallback.
    expect(results.get(key("/a"))).toEqual({
      title: "A",
      site: "public.test",
      imageUrl: `${server.origin}/cover.png`,
      fetchedAt: NOW,
    });
    // A failure is the canonical https attempt's: here the TLS handshake with an http server.
    expect(results.get(key("/image"))).toMatchObject({
      failure: "connection",
    });
    expect(results.get("url:127.0.0.2")).toEqual(
      new RefusedUrlError(HOST_REFUSED, "host"),
    );
  });

  it("names the site after the page that answered, after redirects", async () => {
    routes["/short"] = (response) => {
      response
        .writeHead(301, {
          location: `http://www.public.test:${server.port}/long`,
        })
        .end();
    };
    routes["/long"] = (response) => {
      response
        .writeHead(200, { "content-type": "application/xhtml+xml" })
        .end("<title>Long</title>");
    };
    const options = testFetchOptions(server, {
      "www.public.test": ["127.0.0.1"],
    });
    const results = await createGenericProvider({
      fetch: options,
      now: () => NOW,
    }).fetchMany([key("/short")]);
    expect(results.get(key("/short"))).toMatchObject({
      title: "Long",
      site: "public.test",
    });
  });

  it("decodes the page in the charset its Content-Type names", async () => {
    routes["/latin1"] = (response) => {
      response
        .writeHead(200, { "content-type": 'text/html; charset="ISO-8859-1"' })
        .end(Buffer.from("<title>Caf\xe9</title>", "latin1"));
    };
    routes["/unknown"] = (response) => {
      response
        .writeHead(200, {
          "content-type": "text/html; charset=no-such-charset",
        })
        .end("<title>Café</title>");
    };
    const results = await provider().fetchMany([
      key("/latin1"),
      key("/unknown"),
    ]);
    expect(results.get(key("/latin1"))).toMatchObject({ title: "Café" });
    expect(results.get(key("/unknown"))).toMatchObject({ title: "Café" });
  });
});

describe("the generic provider's fallbacks", () => {
  /** A fetch that answers each URL as `outcomes` says (a host failure when missing), and records what it was asked. */
  function fakeFetch(outcomes: Record<string, FetchFailure | "ok">) {
    const asked: string[] = [];
    const fetchPage = async (url: string): Promise<FetchedPage> => {
      asked.push(url);
      const outcome = outcomes[url] ?? "host";
      if (outcome !== "ok") {
        throw new FetchError(`${outcome} at ${url}`, outcome);
      }
      return {
        url: new URL(url),
        status: 200,
        contentType: "text/html",
        body: Buffer.from(`<title>${url}</title>`),
        truncated: false,
      };
    };
    return { asked, fetchPage };
  }

  /** Looks `url` up through the endpoint, and reads what got cached for its key. */
  async function lookUp(
    url: string,
    fetchPage: ReturnType<typeof fakeFetch>["fetchPage"],
  ) {
    const cache = new MetadataCache<Preview>({ path: ":memory:" });
    try {
      const result = await lookUpPreviews([url], {
        cache,
        queues: new ProviderQueues(),
        providers: [createGenericProvider({ fetchPage, now: () => NOW })],
      });
      return { result: result[url], cached: cache.get("url:victim.test/item") };
    } finally {
      cache.close();
    }
  }

  it("fetches the canonical https URL even when an http URL was sent", async () => {
    // The victim's port 80 is filtered: an http fetch would time out, and that would be cached.
    const { asked, fetchPage } = fakeFetch({
      "https://victim.test/item": "ok",
      "http://victim.test/item": "timeout",
    });
    const { result, cached } = await lookUp(
      "http://victim.test/item",
      fetchPage,
    );
    expect(result).toMatchObject({ title: "https://victim.test/item" });
    expect(cached?.ok).toBe(true);
    expect(asked).toEqual(["https://victim.test/item"]);
  });

  it("falls back to http when nothing answers at https", async () => {
    const { asked, fetchPage } = fakeFetch({
      "https://victim.test/item": "connection",
      "http://victim.test/item": "ok",
    });
    const { result } = await lookUp("https://victim.test/item", fetchPage);
    expect(result).toMatchObject({ title: "http://victim.test/item" });
    expect(asked).toEqual([
      "https://victim.test/item",
      "http://victim.test/item",
    ]);
  });

  it("falls back to www. when the host doesn't resolve, skipping its http", async () => {
    const { asked, fetchPage } = fakeFetch({
      "https://www.victim.test/item": "ok",
    });
    const { result } = await lookUp("http://victim.test/item", fetchPage);
    expect(result).toMatchObject({ title: "https://www.victim.test/item" });
    expect(asked).toEqual([
      "https://victim.test/item",
      "https://www.victim.test/item",
    ]);
  });

  it("caches only the canonical attempt's failure", async () => {
    const { fetchPage } = fakeFetch({
      "https://victim.test/item": "connection",
      "http://victim.test/item": "timeout",
    });
    const { result, cached } = await lookUp(
      "http://victim.test/item",
      fetchPage,
    );
    const canonical = "connection at https://victim.test/item";
    expect(result).toEqual({ error: canonical });
    expect(cached).toEqual({ ok: false, error: canonical });
  });

  it.each(["timeout", "response", "refused"] as const)(
    "stops at a %s failure of the canonical attempt",
    async (failure) => {
      const { asked, fetchPage } = fakeFetch({
        "https://victim.test/item": failure,
        "http://victim.test/item": "ok",
      });
      const { result } = await lookUp("http://victim.test/item", fetchPage);
      expect(result).toEqual({
        error: `${failure} at https://victim.test/item`,
      });
      expect(asked).toEqual(["https://victim.test/item"]);
    },
  );

  it.each([401, 403, 429, 511])(
    "answers an HTTP %i with the blocks-automatic-previews error, cached like any failure",
    async (status) => {
      const fetchPage = (): Promise<FetchedPage> => {
        throw new FetchError(
          `The page answered HTTP ${status}`,
          "response",
          status,
        );
      };
      const { result, cached } = await lookUp(
        "http://victim.test/item",
        fetchPage,
      );
      expect(result).toEqual({ error: BLOCKED_MESSAGE });
      expect(cached).toEqual({ ok: false, error: BLOCKED_MESSAGE });
    },
  );

  it("answers a bot-check page with no title and no metadata the same way", async () => {
    const fetchPage = async (url: string): Promise<FetchedPage> => ({
      url: new URL(url),
      status: 200,
      contentType: "text/html",
      body: Buffer.from("<html><body>Checking your browser</body></html>"),
      truncated: false,
    });
    const { result } = await lookUp("http://victim.test/item", fetchPage);
    expect(result).toEqual({ error: BLOCKED_MESSAGE });
  });

  it("passes the page's type on, unmapped", async () => {
    const results = await createGenericProvider({
      fetchPage: async (url) => ({
        url: new URL(url),
        status: 200,
        contentType: "text/html",
        body: Buffer.from(
          '<script type="application/ld+json">{"@type":"VideoGame","name":"G"}</script>',
        ),
        truncated: false,
      }),
      now: () => NOW,
    }).fetchMany(["url:victim.test/g"]);
    expect(results.get("url:victim.test/g")).toMatchObject({
      title: "G",
      pageType: "VideoGame",
    });
  });
});

describe("GOG game links", () => {
  const page = readFileSync(
    new URL("fixtures/gog-product.html", import.meta.url),
  );

  it("reads a gog:slug: key from the English game page", async () => {
    const asked: string[] = [];
    const fetchPage = async (url: string): Promise<FetchedPage> => {
      asked.push(url);
      return {
        url: new URL(url),
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: page,
        truncated: false,
      };
    };
    const generic = createGenericProvider({ fetchPage, now: () => NOW });
    expect(generic.handles("gog:slug:cyberpunk_2077")).toBe(true);
    expect(generic.handles("gog:product:1495134320")).toBe(false);
    const results = await generic.fetchMany(["gog:slug:cyberpunk_2077"]);
    expect(asked).toEqual(["https://www.gog.com/en/game/cyberpunk_2077"]);
    expect(results.get("gog:slug:cyberpunk_2077")).toMatchObject({
      title: "Cyberpunk 2077",
      imageUrl: expect.stringContaining("images.gog-statics.com"),
      pageType: "Product",
      gogProductId: "2093619782",
      price: {
        amount: 7155,
        currency: "RON",
        originalAmount: 23845,
        fetchedAt: NOW,
      },
    });
  });

  it("fails a delisted game whose page redirects to the store's catalog, rather than taking its preview", async () => {
    const fetchPage = async (): Promise<FetchedPage> => ({
      // G1 §1: `fallout_classic` answers 302 to the catalog.
      url: new URL("https://www.gog.com/games"),
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: Buffer.from(
        "<html><head><title>Browse games | GOG.com</title></head></html>",
      ),
      truncated: false,
    });
    const generic = createGenericProvider({ fetchPage, now: () => NOW });
    const result = (await generic.fetchMany(["gog:slug:fallout_classic"])).get(
      "gog:slug:fallout_classic",
    );
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toBe(NO_GOG_PAGE_MESSAGE);
  });
});
