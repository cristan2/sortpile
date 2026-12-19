import type { Inspection } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  formatAge,
  formatDuration,
  metaRow,
  prettyJson,
  requestLine,
  summaryParts,
} from "./format.ts";

const inspection = (summary: Partial<Inspection["summary"]>): Inspection => ({
  summary: {
    provider: "generic",
    challenge: { challenged: false, marks: [] },
    timeMs: 340,
    ...summary,
  },
  result: { target: "item", preview: { error: "Gone" } },
  metadata: [],
  routing: { url: "https://store.example/a" },
  requests: [],
});

describe("summaryParts", () => {
  it("words the provider, status, verdict, time and cache age", () => {
    expect(
      summaryParts(inspection({ status: 200, cachedAgeMs: 3 * 3_600_000 })),
    ).toEqual([
      "generic",
      "HTTP 200",
      "not challenged",
      "340 ms",
      "cached 3 h ago",
    ]);
  });

  it("names a challenge's rules, and says when nothing answered", () => {
    const challenge = {
      challenged: true,
      marks: [
        { rule: "blocking-status" as const, request: 0, detail: "HTTP 403" },
      ],
    };
    const request = {
      method: "GET",
      url: "https://store.example/a",
      timeMs: 1,
      headers: {},
    };
    expect(
      summaryParts({
        ...inspection({ challenge, timeMs: 1234 }),
        requests: [request],
      }),
    ).toEqual([
      "generic",
      "no answer",
      "challenged: blocking-status (HTTP 403)",
      "1.2 s",
      "not cached",
    ]);
  });
});

describe("requestLine", () => {
  const request = {
    method: "GET",
    url: "https://store.example/a",
    timeMs: 12,
    headers: {},
  };

  it("shows the status and the error of an answer that broke off", () => {
    expect(requestLine({ ...request, status: 200 })).toBe("GET 200 · 12 ms");
    expect(requestLine({ ...request, status: 200, error: "terminated" })).toBe(
      "GET 200 · terminated · 12 ms",
    );
    expect(requestLine({ ...request, error: "Timed out" })).toBe(
      "GET no answer · Timed out · 12 ms",
    );
  });
});

describe("a link nothing fetches", () => {
  it("says no request was made, not that none was answered", () => {
    expect(summaryParts(inspection({}))).toContain("no requests");
  });
});

describe("formatting", () => {
  it("picks the largest whole unit", () => {
    expect([900, 90_000, 2 * 86_400_000].map(formatAge)).toEqual([
      "0 s",
      "1 min",
      "2 d",
    ]);
    expect(formatDuration(999)).toBe("999 ms");
  });

  it("lays out JSON and leaves a cut block as it is", () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson('{"a":')).toBe('{"a":');
  });

  it("names a meta tag by the attribute that names it", () => {
    expect(metaRow({ property: "og:title", content: "Lamp" })).toEqual([
      "og:title",
      "Lamp",
    ]);
    expect(metaRow({ charset: "utf-8" })).toEqual(["", 'charset="utf-8"']);
  });
});
