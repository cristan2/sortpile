import { describe, expect, it } from "vitest";
import { statusText, timeText } from "./text.ts";

const NOON = new Date(2026, 11, 22, 12).getTime();
const HOUR = 3_600_000;

describe("the status in the main menu (§17.6)", () => {
  it("says when it last synced, with the day only when it isn't today", () => {
    expect(statusText({ kind: "idle" }, NOON - HOUR, NOON)).toMatch(
      /^Last synced at .*11/,
    );
    expect(statusText({ kind: "idle" }, NOON - 24 * HOUR, NOON)).toMatch(
      /^Last synced .*2026.* at .*12/,
    );
    expect(statusText({ kind: "idle" }, undefined, NOON)).toBe(
      "Not synced yet.",
    );
  });

  it("says why it isn't synced, and still when it last was", () => {
    const failed = { kind: "failed", error: new Error("no network") } as const;
    expect(statusText(failed, undefined, NOON)).toBe(
      "The last sync failed (no network).",
    );
    expect(statusText(failed, NOON, NOON)).toMatch(
      /^The last sync failed \(no network\)\. Last synced at/,
    );
    expect(statusText({ kind: "waiting" }, NOON, NOON)).toMatch(/waiting/);
    expect(statusText({ kind: "conflict", later: true }, NOON, NOON)).toMatch(
      /choose/,
    );
    expect(statusText({ kind: "newer-schema" }, NOON, NOON)).toMatch(/Reload/);
  });

  it("says that a sync the user asked for runs, and that it is over even with nothing new", () => {
    const idle = { kind: "idle" } as const;
    expect(statusText(idle, NOON, NOON, "running")).toBe("Syncing…");
    expect(statusText(idle, NOON, NOON, "over")).toMatch(
      /^Up to date\. Last synced at/,
    );
  });

  it("never says it is up to date when the sync asked for failed, or changes wait", () => {
    const failed = { kind: "failed", error: new Error("no network") } as const;
    for (const status of [failed, { kind: "waiting" } as const])
      expect(statusText(status, NOON, NOON, "over")).toBe(
        statusText(status, NOON, NOON),
      );
  });
});

describe("a time in a sentence", () => {
  it("names the day, also when it is today", () => {
    expect(timeText(NOON - HOUR, NOON)).toMatch(/^today at .*11/);
    expect(timeText(NOON - 24 * HOUR, NOON)).toMatch(/2026.* at .*12/);
  });
});
