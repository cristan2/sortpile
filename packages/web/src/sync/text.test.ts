import { describe, expect, it } from "vitest";
import { statusText, timeText } from "./text.ts";

const NOON = new Date(2026, 11, 22, 12).getTime();
const HOUR = 3_600_000;

describe("the status in the main menu (§17.6)", () => {
  it("says when it last synced, with the date only on another day", () => {
    expect(timeText(NOON - HOUR, NOON)).toMatch(/^today at .*11/);
    expect(timeText(NOON - 24 * HOUR, NOON)).toMatch(/2026.* at .*12/);
    expect(statusText({ kind: "idle" }, NOON, NOON)).toMatch(
      /^Last synced today at/,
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
      /^The last sync failed \(no network\)\. Last synced today/,
    );
    expect(statusText({ kind: "waiting" }, NOON, NOON)).toMatch(/waiting/);
    expect(statusText({ kind: "conflict", later: true }, NOON, NOON)).toMatch(
      /choose/,
    );
    expect(statusText({ kind: "newer-schema" }, NOON, NOON)).toMatch(/Reload/);
  });
});
