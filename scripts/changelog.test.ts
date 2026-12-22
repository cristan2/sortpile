import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareVersions,
  newestRelease,
  parseChangelog,
  versionIn,
  versionLine,
} from "./changelog.ts";

const read = (path: string) =>
  readFileSync(join(import.meta.dirname, "..", path), "utf8");

describe("parseChangelog", () => {
  it("reads each entry's version, date and notes, and skips the introduction", () => {
    const text =
      "# Changelog\r\n\r\nWhat changed.\r\n\r\n## 0.0.10 (2026-12-23)\r\n\r\n- One\r\n- Two\r\n\r\n## 0.0.9 (2026-12-21)\r\n\r\n### New\r\n\r\nText\r\n";
    expect(parseChangelog(text)).toEqual([
      { version: "0.0.10", date: "2026-12-23", notes: "- One\n- Two" },
      { version: "0.0.9", date: "2026-12-21", notes: "### New\n\nText" },
    ]);
  });

  it.each(["## 0.0.2", "## v0.0.2 (2026-12-23)", "## Unreleased"])(
    "refuses the heading %s",
    (heading) => {
      expect(() => parseChangelog(`# Changelog\n\n${heading}\n`)).toThrow(
        heading,
      );
    },
  );
});

describe("versions", () => {
  it("compares by number, not by text", () => {
    expect(compareVersions("0.0.10", "0.0.9")).toBeGreaterThan(0);
    expect(compareVersions("0.9.9", "1.0.0")).toBeLessThan(0);
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
  });

  it("finds the newest release among the tags", () => {
    expect(newestRelease(["v0.0.9", "v0.0.10", "v1", "backup", "v0.0.2"])).toBe(
      "0.0.10",
    );
    expect(newestRelease(["backup"])).toBeUndefined();
  });

  it("reads the version the source sets", () => {
    expect(versionIn(`/** Doc. */\n${versionLine("1.2.3")}\n`)).toBe("1.2.3");
    expect(() => versionIn("export const other = 1;")).toThrow();
  });
});

describe("CHANGELOG.md", () => {
  const entries = parseChangelog(read("CHANGELOG.md"));

  it("starts with the app's version", () => {
    expect(entries[0]?.version).toBe(
      versionIn(read("packages/core/src/index.ts")),
    );
  });

  it("goes from newest to oldest, each entry with notes", () => {
    const versions = entries.map((entry) => entry.version);
    expect(versions).toEqual(
      [...new Set(versions)].sort((a, b) => compareVersions(b, a)),
    );
    for (const entry of entries) expect(entry.notes).not.toBe("");
  });
});
