import { DEBUG_TOKEN_HEADER, INSPECT_PATH } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { DEBUG_OFF_MESSAGE, requestInspection } from "./request.ts";

const TOKEN = "test-token";
const INSPECTION = {
  summary: {},
  result: {},
  metadata: [],
  routing: {},
  requests: [],
};

const answering =
  (body: string, status = 200): typeof fetch =>
  async () =>
    new Response(body, { status });

const ask = (fetchFn: typeof fetch) =>
  requestInspection(
    TOKEN,
    { url: "https://store.example/a" },
    new AbortController().signal,
    fetchFn,
  );

describe("requestInspection", () => {
  it("posts the link with the token in its header", async () => {
    let sent: [unknown, RequestInit | undefined] | undefined;
    const outcome = await ask(async (input, init) => {
      sent = [input, init];
      return new Response(JSON.stringify(INSPECTION));
    });
    expect(outcome).toEqual({ inspection: INSPECTION });
    expect(sent?.[0]).toBe(INSPECT_PATH);
    expect(sent?.[1]?.headers).toMatchObject({ [DEBUG_TOKEN_HEADER]: TOKEN });
    expect(sent?.[1]?.body).toBe('{"url":"https://store.example/a"}');
  });

  it("says debug mode is off for a 404", async () => {
    expect(await ask(answering('{"error":"Not found"}', 404))).toEqual({
      problem: DEBUG_OFF_MESSAGE,
      off: true,
    });
  });

  it("shows a refusal's own message, such as a 501's", async () => {
    expect(await ask(answering('{"error":"Not built yet"}', 501))).toEqual({
      problem: "Not built yet",
    });
    expect(await ask(answering("<html>", 502))).toEqual({
      problem: "The server answered HTTP 502.",
    });
  });

  it("rejects an answer that isn't an inspection", async () => {
    expect(await ask(answering("{}"))).toEqual({
      problem: "The server's answer wasn't an inspection.",
    });
  });

  it("never repeats a thrown error, which may quote the token", async () => {
    const outcome = await ask(async () => {
      throw new TypeError(`Invalid header value ${TOKEN}`);
    });
    expect(JSON.stringify(outcome)).not.toContain(TOKEN);
  });
});
