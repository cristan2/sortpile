import { MAX_INSPECTION_BLOCK_BYTES } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  currentRecorder,
  rawBlock,
  recordedHeaders,
  recordingFetch,
  Recorder,
  REDACTED,
  redactUrl,
  withRecorder,
} from "./recorder.ts";

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("rawBlock", () => {
  it("keeps a block within the limit whole", () => {
    expect(rawBlock("{}")).toEqual({ text: "{}", bytes: 2 });
  });

  it("cuts a longer one at the limit, never inside a character, and marks it", () => {
    const text = "é".repeat(MAX_INSPECTION_BLOCK_BYTES); // 2 bytes each
    const block = rawBlock(`a${text}`);
    expect(block.truncated).toBe(true);
    expect(block.bytes).toBe(1 + 2 * MAX_INSPECTION_BLOCK_BYTES);
    expect(Buffer.byteLength(block.text)).toBe(MAX_INSPECTION_BLOCK_BYTES - 1);
    expect(block.text).not.toContain("�");
  });
});

describe("redactUrl", () => {
  it("replaces the values of key and token parameters", () => {
    expect(
      redactUrl("https://api.example/x?key=SECRET&appids=620&access_token=T"),
    ).toBe(
      `https://api.example/x?key=${encodeURIComponent(REDACTED)}&appids=620&access_token=${encodeURIComponent(REDACTED)}`,
    );
  });

  it("leaves other URLs, and text that isn't one, as they are", () => {
    expect(redactUrl("https://store.example/game?id=7")).toBe(
      "https://store.example/game?id=7",
    );
    expect(redactUrl("not a url")).toBe("not a url");
  });
});

describe("recordedHeaders", () => {
  it("drops set-cookie and lower-cases names", () => {
    expect(
      recordedHeaders([
        ["Content-Type", "text/html"],
        ["Set-Cookie", "session=1"],
        ["Vary", ["a", "b"]],
      ]),
    ).toEqual({ "content-type": "text/html", vary: "a, b" });
  });
});

describe("recordingFetch", () => {
  it("outside an inspection, calls fetch as it is and records nothing", async () => {
    const calls: unknown[] = [];
    const response = json({ ok: true });
    const fetchFn = recordingFetch(async (input, init) => {
      calls.push([input, init]);
      return response;
    });
    expect(currentRecorder()).toBeUndefined();
    expect(await fetchFn("https://api.example/x", { method: "POST" })).toBe(
      response,
    );
    expect(calls).toEqual([["https://api.example/x", { method: "POST" }]]);
  });

  it("inside one, records the request and the JSON it answered, redacted", async () => {
    const recorder = new Recorder(["test-secret-key"]);
    const fetchFn = recordingFetch(async () =>
      json(
        { access_token: "handed-out-token", note: "test-secret-key" },
        { "set-cookie": "s=1", "x-eresult": "1" },
      ),
    );
    const response = await withRecorder(recorder, () =>
      fetchFn(new URL("https://api.example/x?key=test-secret-key"), {
        method: "post",
      }),
    );
    // The provider still reads the body.
    expect(await response.json()).toMatchObject({ note: "test-secret-key" });
    const [request] = recorder.requests;
    expect(request).toMatchObject({
      method: "POST",
      status: 200,
      contentType: "application/json",
      headers: { "x-eresult": "1", "content-type": "application/json" },
    });
    expect(request?.headers).not.toHaveProperty("set-cookie");
    expect(recorder.metadata).toHaveLength(1);
    const answer = JSON.stringify(
      recorder.redacted({ r: recorder.requests, m: recorder.metadata }),
    );
    expect(answer).not.toContain("test-secret-key");
    expect(answer).not.toContain("handed-out-token");
    expect(answer).toContain(REDACTED);
  });

  it("redacts a bearer token sent in a request, and a token in a location", async () => {
    const recorder = new Recorder();
    const fetchFn = recordingFetch(async () =>
      json(
        { message: "bad token kept-token-value" },
        { location: "https://api.example/y?token=other-token" },
      ),
    );
    await withRecorder(recorder, () =>
      fetchFn("https://api.example/x", {
        headers: { authorization: "Bearer kept-token-value" },
      }),
    );
    const answer = JSON.stringify(
      recorder.redacted({ r: recorder.requests, m: recorder.metadata }),
    );
    expect(answer).not.toContain("kept-token-value");
    expect(answer).not.toContain("other-token");
  });

  it("leaves no part of a secret at a block's cut", () => {
    const recorder = new Recorder(["test-secret-key"]);
    recorder.json(
      "https://api.example/x",
      200,
      "a".repeat(MAX_INSPECTION_BLOCK_BYTES - 11) + "test-secret-key",
    );
    expect(JSON.stringify(recorder.metadata)).not.toContain("test-secret");
  });

  it("lists requests in the order they were started", async () => {
    const recorder = new Recorder();
    const fetchFn = recordingFetch(async (input) => {
      if (input === "https://api.example/slow")
        await new Promise((resolve) => setTimeout(resolve, 10));
      return json({});
    });
    await withRecorder(recorder, () =>
      Promise.all([
        fetchFn("https://api.example/slow"),
        fetchFn("https://api.example/fast"),
      ]),
    );
    expect(recorder.requests.map((r) => r.url)).toEqual([
      "https://api.example/slow",
      "https://api.example/fast",
    ]);
  });

  it("records a request that got no answer, and still throws", async () => {
    const recorder = new Recorder();
    const fetchFn = recordingFetch(() =>
      Promise.reject(new TypeError("fetch failed")),
    );
    await expect(
      withRecorder(recorder, () => fetchFn("https://api.example/x")),
    ).rejects.toThrow("fetch failed");
    expect(recorder.requests).toMatchObject([
      { method: "GET", error: "fetch failed", headers: {} },
    ]);
    expect(recorder.requests[0]).not.toHaveProperty("status");
  });
});

describe("Recorder.redacted", () => {
  it("replaces a secret as it is, JSON-escaped and URL-encoded", () => {
    const secret = 'se"cret/1';
    const recorder = new Recorder([secret]);
    const out = JSON.stringify(
      recorder.redacted({
        a: `x ${secret} y`,
        b: `q=${encodeURIComponent(secret)}`,
      }),
    );
    expect(out).not.toContain('se\\"cret');
    expect(out).not.toContain(encodeURIComponent(secret));
  });

  it("keeps numbers, and leaves nothing of a secret that holds another", () => {
    const recorder = new Recorder([" 123456 ", "longer-123456-secret"]);
    expect(
      recorder.redacted({ n: 1234567, a: "longer-123456-secret 123456" }),
    ).toEqual({ n: 1234567, a: `${REDACTED} ${REDACTED}` });
  });

  it("ignores secrets too short to redact safely", () => {
    const recorder = new Recorder(["ab", "   "]);
    expect(recorder.redacted({ a: "abc" })).toEqual({ a: "abc" });
  });
});
