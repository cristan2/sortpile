import { CHALLENGE_RULES, type RecordedRequest } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { challengeVerdict, RULES } from "./challenge.ts";

function request(
  status: number | undefined,
  headers: Record<string, string> = {},
  title?: string,
): RecordedRequest {
  return {
    method: "GET",
    url: "https://store.example/game",
    ...(status !== undefined && { status }),
    timeMs: 1,
    headers,
    ...(title !== undefined && { title }),
  };
}

describe("challengeVerdict", () => {
  it("has a rule for every name §16.2.5 lists", () => {
    expect(Object.keys(RULES)).toEqual([...CHALLENGE_RULES]);
  });

  it("finds nothing in a page that answered", () => {
    expect(
      challengeVerdict([request(200, { server: "nginx" }, "A game")]),
    ).toEqual({ challenged: false, marks: [] });
  });

  it.each([401, 403, 429, 503, 511])("blocking-status: HTTP %i", (status) => {
    expect(challengeVerdict([request(status)]).marks).toEqual([
      { rule: "blocking-status", request: 0, detail: `HTTP ${status}` },
    ]);
  });

  it("blocking-status: not a 404 or a 500", () => {
    expect(challengeVerdict([request(404), request(500)]).challenged).toBe(
      false,
    );
  });

  it("cloudflare-header: cf-mitigated: challenge", () => {
    expect(
      challengeVerdict([request(200, { "cf-mitigated": "challenge" })]).marks,
    ).toEqual([
      {
        rule: "cloudflare-header",
        request: 0,
        detail: "cf-mitigated: challenge",
      },
    ]);
  });

  it.each(["Just a moment...", "Just a moment…", "just a moment"])(
    "cloudflare-title: %s",
    (title) => {
      expect(
        challengeVerdict([request(200, {}, title)]).marks.map((m) => m.rule),
      ).toEqual(["cloudflare-title"]);
    },
  );

  it("cloudflare-title: from the page recorded at the request's final URL", () => {
    const verdict = challengeVerdict(
      [request(200)],
      [
        {
          kind: "page",
          url: "https://store.example/game",
          status: 200,
          title: "Just a moment...",
          meta: [],
          jsonLd: [],
        },
      ],
    );
    expect(verdict.marks.map((m) => m.rule)).toEqual(["cloudflare-title"]);
  });

  it("flags Cloudflare's 403 challenge by all three of its marks", () => {
    const verdict = challengeVerdict([
      request(
        403,
        { "cf-mitigated": "challenge", server: "cloudflare" },
        "Just a moment...",
      ),
    ]);
    expect(verdict.challenged).toBe(true);
    expect(verdict.marks.map((m) => m.rule)).toEqual([
      "blocking-status",
      "cloudflare-header",
      "cloudflare-title",
    ]);
  });

  it.each([
    [{ "x-datadome": "protected" }, "x-datadome header"],
    [{ "x-datadome-cid": "abc" }, "x-datadome-cid header"],
    [{ "x-dd-b": "1" }, "x-dd-b header"],
    [{ server: "DataDome" }, "server: DataDome"],
  ])("datadome: %o", (headers, detail) => {
    expect(challengeVerdict([request(405, headers)]).marks).toEqual([
      { rule: "datadome", request: 0, detail },
    ]);
    // A page it lets through isn't a wall.
    expect(challengeVerdict([request(200, headers)]).challenged).toBe(false);
  });

  it("akamai: AkamaiGHost or akamai-grn on a refusal, not on a page that answered", () => {
    expect(
      challengeVerdict([request(200, { server: "AkamaiGHost" })]).challenged,
    ).toBe(false);
    expect(
      challengeVerdict([request(404, { server: "AkamaiGHost" })]).marks,
    ).toEqual([
      {
        rule: "akamai",
        request: 0,
        detail: "server: AkamaiGHost with HTTP 404",
      },
    ]);
    expect(
      challengeVerdict([request(404, { "akamai-grn": "0.1" })]).marks,
    ).toEqual([
      { rule: "akamai", request: 0, detail: "akamai-grn header with HTTP 404" },
    ]);
  });

  it("names each mark's request by its index", () => {
    const verdict = challengeVerdict([request(undefined), request(429)]);
    expect(verdict.marks).toEqual([
      { rule: "blocking-status", request: 1, detail: "HTTP 429" },
    ]);
  });
});
