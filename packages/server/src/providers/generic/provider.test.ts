import type { ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RefusedUrlError } from "../../net/safe-fetch.ts";
import {
  startTestServer,
  testFetchOptions,
  type TestServer,
} from "../../net/test-server.ts";
import { createGenericProvider } from "./provider.ts";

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

describe("the generic provider", () => {
  it("handles generic keys only", () => {
    expect(provider().handles("url:example.com")).toBe(true);
    expect(provider().handles("steam:app:620")).toBe(false);
  });

  it("gives each URL its page's preview, or the error", async () => {
    routes["/a"] = (response) => {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end('<title>A</title><meta property="og:image" content="cover.png">');
    };
    routes["/image"] = (response) => {
      response.writeHead(200, { "content-type": "image/png" }).end("PNG");
    };
    const results = await provider().fetchMany(
      new Map([
        ["url:public.test/a", `${server.origin}/a`],
        ["url:public.test/image", `${server.origin}/image`],
        ["url:public.test/missing", `${server.origin}/missing`],
        ["url:127.0.0.2", "http://127.0.0.2/"],
      ]),
    );
    expect(results.get("url:public.test/a")).toEqual({
      title: "A",
      site: "public.test",
      imageUrl: `${server.origin}/cover.png`,
      fetchedAt: NOW,
    });
    expect(results.get("url:public.test/image")).toEqual(
      new Error("The page is not HTML (image/png)"),
    );
    expect(results.get("url:public.test/missing")).toEqual(
      new Error("The page answered HTTP 404"),
    );
    expect(results.get("url:127.0.0.2")).toBeInstanceOf(RefusedUrlError);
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
    }).fetchMany(
      new Map([["url:public.test/short", `${server.origin}/short`]]),
    );
    expect(results.get("url:public.test/short")).toMatchObject({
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
    const results = await provider().fetchMany(
      new Map([
        ["url:public.test/latin1", `${server.origin}/latin1`],
        ["url:public.test/unknown", `${server.origin}/unknown`],
      ]),
    );
    expect(results.get("url:public.test/latin1")).toMatchObject({
      title: "Café",
    });
    expect(results.get("url:public.test/unknown")).toMatchObject({
      title: "Café",
    });
  });
});
