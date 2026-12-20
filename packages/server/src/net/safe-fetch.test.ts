import type { ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  HOST_REFUSED,
  RefusedUrlError,
  safeFetch,
  USER_AGENT,
} from "./safe-fetch.ts";
import {
  fakeResolver,
  startTestServer,
  TEST_HOST,
  testFetchOptions,
  type TestServer,
} from "../../test/test-server.ts";

/** What the test server does with the next requests, by path. */
let routes: Record<string, (response: ServerResponse) => void>;
let server: TestServer;

beforeEach(async () => {
  routes = {};
  server = await startTestServer((request, response) => {
    const route = routes[request.url ?? ""];
    if (route === undefined) {
      response.writeHead(404).end();
    } else {
      route(response);
    }
  });
});

afterEach(async () => {
  await server.close();
});

function html(body: string) {
  return (response: ServerResponse): void => {
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8" })
      .end(body);
  };
}

function redirect(location: string, status = 302) {
  return (response: ServerResponse): void => {
    response.writeHead(status, { location }).end();
  };
}

describe("safeFetch: the URL", () => {
  it.each([
    "ftp://example.com/",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,hi",
    "gopher://example.com/",
  ])("refuses the scheme of %s", async (url) => {
    await expect(safeFetch(url, { resolve: fakeResolver({}) })).rejects.toThrow(
      new RefusedUrlError("Only http and https URLs are fetched"),
    );
  });

  it.each([
    "http://example.com:8080/",
    "https://example.com:22/",
    "http://example.com:0/",
  ])("refuses the port of %s", async (url) => {
    const resolve = fakeResolver({ "example.com": ["93.184.215.14"] });
    await expect(safeFetch(url, { resolve })).rejects.toBeInstanceOf(
      RefusedUrlError,
    );
    expect(resolve.calls).toEqual([]);
  });

  it("refuses a URL with a user name or password", async () => {
    await expect(
      safeFetch("http://ana:secret@example.com/", {
        resolve: fakeResolver({}),
      }),
    ).rejects.toBeInstanceOf(RefusedUrlError);
  });

  it("refuses something that isn't a URL", async () => {
    await expect(safeFetch("not a url")).rejects.toBeInstanceOf(
      RefusedUrlError,
    );
  });
});

describe("safeFetch: the address, checked before connecting", () => {
  /** Private addresses reached directly, with the test server's port allowed so only the address can refuse. */
  it.each([
    ["localhost", "localhost"],
    ["127.0.0.1", "127.0.0.1"],
    ["127.0.0.1 in hex", "0x7f.1"],
    ["127.0.0.1 as one number", "2130706433"],
    ["::1", "[::1]"],
    ["IPv4-mapped ::1", "[::ffff:127.0.0.1]"],
    ["10.0.0.1", "10.0.0.1"],
    ["192.168.1.1", "192.168.1.1"],
    ["the cloud metadata address", "169.254.169.254"],
    ["a hostname resolving to a private address", "intranet.test"],
    ["a hostname with one private address among public ones", "mixed.test"],
    ["a hostname resolving to an IPv4-mapped loopback", "mapped.test"],
    ["a hostname resolving to a NAT64 address", "nat64.test"],
    ["a hostname resolving to a 6to4 address", "6to4.test"],
  ])("refuses %s", async (_name, host) => {
    const options = {
      resolve: fakeResolver({
        localhost: ["127.0.0.1", "::1"],
        "intranet.test": ["10.1.2.3"],
        "mixed.test": ["93.184.215.14", "192.168.0.10"],
        "mapped.test": ["::ffff:7f00:1"],
        "nat64.test": ["64:ff9b::7f00:1"],
        "6to4.test": ["2002:7f00:1::1"],
      }),
      allowedPorts: new Set([server.port]),
    };
    routes["/"] = html("<title>secret</title>");
    await expect(
      safeFetch(`http://${host}:${server.port}/`, options),
    ).rejects.toBeInstanceOf(RefusedUrlError);
    expect(server.connections).toBe(0);
  });

  it("gives a private host and one that doesn't resolve the same refusal, naming no address", async () => {
    const resolve = fakeResolver({ "intranet.test": ["10.1.2.3"] });
    const refusal = new RefusedUrlError(HOST_REFUSED, "host");
    await expect(
      safeFetch("http://intranet.test/", { resolve }),
    ).rejects.toThrow(refusal);
    await expect(
      safeFetch("http://nowhere.test/", { resolve }),
    ).rejects.toThrow(refusal);
    await expect(
      safeFetch("http://empty.test/", { resolve: async () => [] }),
    ).rejects.toThrow(refusal);
  });

  it("tells the kinds of failure apart for the generic provider's fallbacks", async () => {
    const resolve = fakeResolver({ "intranet.test": ["10.1.2.3"] });
    await expect(
      safeFetch("http://intranet.test/", { resolve }),
    ).rejects.toMatchObject({ failure: "host" });
    await expect(
      safeFetch("ftp://intranet.test/", { resolve }),
    ).rejects.toMatchObject({ failure: "refused" });
  });
});

describe("safeFetch: a public page", () => {
  it("fetches it, naming sortpile and nothing else about the client", async () => {
    routes["/page?q=1"] = html("<title>Hello</title>");
    const page = await safeFetch(
      `${server.origin}/page?q=1#frag`,
      testFetchOptions(server),
    );
    expect(page.body.toString()).toBe("<title>Hello</title>");
    expect(page.contentType).toBe("text/html; charset=utf-8");
    expect(page.url.href).toBe(`${server.origin}/page?q=1`);
    expect(page.truncated).toBe(false);
    const [request] = server.requests;
    expect(request?.headers["user-agent"]).toBe(USER_AGENT);
    expect(request?.headers["host"]).toBe(`${TEST_HOST}:${server.port}`);
    expect(request?.headers["cookie"]).toBeUndefined();
    expect(request?.headers["referer"]).toBeUndefined();
  });

  it("connects to the checked address and never resolves the hostname again (DNS rebinding)", async () => {
    // The first answer is the test server; any later one would be private.
    let answers = 0;
    const options = testFetchOptions(server);
    const resolve = async (hostname: string) => {
      answers++;
      return options.resolve(answers === 1 ? hostname : "10.0.0.1");
    };
    routes["/"] = html("<title>ok</title>");
    const page = await safeFetch(`${server.origin}/`, { ...options, resolve });
    expect(page.body.toString()).toBe("<title>ok</title>");
    expect(answers).toBe(1);
  });

  it("re-resolves and re-checks the hostname on every redirect hop", async () => {
    let answers = 0;
    const options = testFetchOptions(server);
    const resolve = async (hostname: string) => {
      answers++;
      return options.resolve(answers === 1 ? hostname : "10.0.0.1");
    };
    routes["/"] = redirect("/next");
    routes["/next"] = html("<title>never</title>");
    await expect(
      safeFetch(`${server.origin}/`, { ...options, resolve }),
    ).rejects.toBeInstanceOf(RefusedUrlError);
    expect(server.requests.map((r) => r.url)).toEqual(["/"]);
  });

  it.each([
    ["10.0.0.1", () => "http://10.0.0.1/"],
    [
      "the cloud metadata address",
      () => "http://169.254.169.254/latest/meta-data/",
    ],
    ["::1", () => `http://[::1]:${server.port}/`],
    ["IPv4-mapped 127.0.0.1", () => `http://[::ffff:7f00:1]:${server.port}/`],
    ["localhost", () => `http://localhost:${server.port}/`],
    [
      "a hostname resolving to a private address",
      () => "http://intranet.test/",
    ],
    ["a scheme other than http", () => "file:///etc/passwd"],
    ["another port", () => `http://${TEST_HOST}:22/`],
  ])("refuses a redirect to %s", async (_name, target) => {
    routes["/"] = redirect(target());
    const options = testFetchOptions(server, {
      localhost: ["::1", "127.0.0.1"],
      "intranet.test": ["192.168.1.1"],
    });
    await expect(
      safeFetch(`${server.origin}/`, options),
    ).rejects.toBeInstanceOf(RefusedUrlError);
    expect(server.requests).toHaveLength(1);
  });

  it("follows up to 3 redirects, relative or absolute, and refuses a 4th", async () => {
    routes["/1"] = redirect("/2", 301);
    routes["/2"] = redirect(`${server.origin}/3`, 307);
    routes["/3"] = redirect("4", 308);
    routes["/4"] = html("<title>end</title>");
    const page = await safeFetch(
      `${server.origin}/1`,
      testFetchOptions(server),
    );
    expect(page.url.pathname).toBe("/4");

    routes["/0"] = redirect("/1", 303);
    await expect(
      safeFetch(`${server.origin}/0`, testFetchOptions(server)),
    ).rejects.toThrow(
      new RefusedUrlError("The page redirected more than 3 times"),
    );
  });

  it("fails on an error status", async () => {
    await expect(
      safeFetch(`${server.origin}/missing`, testFetchOptions(server)),
    ).rejects.toThrow("The page answered HTTP 404");
    routes["/"] = (response) => response.writeHead(302).end(); // No Location.
    await expect(
      safeFetch(`${server.origin}/`, testFetchOptions(server)),
    ).rejects.toThrow("The page answered HTTP 302");
  });

  it("refuses a body of a type it wasn't asked to read", async () => {
    routes["/image"] = (response) => {
      response.writeHead(200, { "content-type": "image/png" }).end("PNG");
    };
    await expect(
      safeFetch(`${server.origin}/image`, {
        ...testFetchOptions(server),
        accept: (type) => type === "text/html",
      }),
    ).rejects.toThrow("The page is not HTML (image/png)");
  });
});

describe("safeFetch: the limits", () => {
  it("fails when the server switches protocols and closes, rather than wait for ever", async () => {
    routes["/"] = (response) => {
      response.socket?.end(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
      );
    };
    await expect(
      safeFetch(`${server.origin}/`, testFetchOptions(server)),
    ).rejects.toMatchObject({ failure: "connection" });
  });

  it("gives up when the server doesn't answer in time", async () => {
    routes["/"] = () => {}; // Never answers.
    await expect(
      safeFetch(`${server.origin}/`, {
        ...testFetchOptions(server),
        timeoutMs: 100,
      }),
    ).rejects.toThrow("The page took longer than 100 ms");
  });

  it("gives up when the body doesn't finish in time", async () => {
    routes["/"] = (response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.write("<title>start"); // and never ends
    };
    await expect(
      safeFetch(`${server.origin}/`, {
        ...testFetchOptions(server),
        timeoutMs: 100,
      }),
    ).rejects.toThrow("The page took longer than 100 ms");
  });

  it("reads only the first maxBytes of the body", async () => {
    routes["/"] = (response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<title>t</title>" + "x".repeat(100_000));
    };
    const page = await safeFetch(`${server.origin}/`, {
      ...testFetchOptions(server),
      maxBytes: 1000,
    });
    expect(page.body).toHaveLength(1000);
    expect(page.body.toString().startsWith("<title>t</title>xxx")).toBe(true);
    expect(page.truncated).toBe(true);
  });

  it("stops reading a body that never ends once it has maxBytes", async () => {
    routes["/"] = (response) => {
      response.writeHead(200, { "content-type": "text/html" });
      const chunk = "y".repeat(1024);
      const timer = setInterval(() => response.write(chunk), 1);
      response.on("close", () => clearInterval(timer));
    };
    const page = await safeFetch(`${server.origin}/`, {
      ...testFetchOptions(server),
      maxBytes: 4096,
      timeoutMs: 2000,
    });
    expect(page.body).toHaveLength(4096);
    expect(page.truncated).toBe(true);
  });

  it("caps a compressed body after decompressing it", async () => {
    const text = "<title>zipped</title>" + "z".repeat(1_000_000);
    routes["/"] = (response) => {
      response
        .writeHead(200, {
          "content-type": "text/html",
          "content-encoding": "gzip",
        })
        .end(gzipSync(text));
    };
    const page = await safeFetch(`${server.origin}/`, {
      ...testFetchOptions(server),
      maxBytes: 100,
    });
    expect(page.body.toString()).toBe(text.slice(0, 100));
    expect(page.truncated).toBe(true);
  });

  it("decompresses a small compressed body whole", async () => {
    routes["/"] = (response) => {
      response
        .writeHead(200, {
          "content-type": "text/html",
          "content-encoding": "gzip",
        })
        .end(gzipSync("<title>small</title>"));
    };
    const page = await safeFetch(`${server.origin}/`, testFetchOptions(server));
    expect(page.body.toString()).toBe("<title>small</title>");
    expect(page.truncated).toBe(false);
  });

  it("tells a closed port, a timeout and a bad answer apart", async () => {
    const closed = await startTestServer(() => {});
    const options = testFetchOptions(closed);
    await closed.close();
    await expect(safeFetch(`${closed.origin}/`, options)).rejects.toMatchObject(
      { failure: "connection" },
    );

    routes["/"] = () => {};
    await expect(
      safeFetch(`${server.origin}/`, {
        ...testFetchOptions(server),
        timeoutMs: 50,
      }),
    ).rejects.toMatchObject({ failure: "timeout" });
    await expect(
      safeFetch(`${server.origin}/missing`, testFetchOptions(server)),
    ).rejects.toMatchObject({ failure: "response" });
  });
});
