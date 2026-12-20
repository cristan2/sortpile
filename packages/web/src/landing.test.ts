import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The marks in `landing.html` that let the server leave out a way in that is off (SPEC §7.10, §12.7). */

const html = readFileSync(new URL("../landing.html", import.meta.url), "utf8");

/** The page without one way in: each part between its pair of comments cut out. */
const without = (way: "steam" | "password") =>
  html.replace(
    new RegExp(`<!-- way-in:${way} -->.*?<!-- /way-in:${way} -->`, "gs"),
    "",
  );

const STEAM =
  /\/auth\/steam|through Steam|Steam ID|Valve|id="signin-failed"|id="blocked"/g;
const PASSWORD =
  /\/auth\/password|type="password"|I have a password|id="wrong-password"/g;

/** Which of a way in's parts the HTML holds, each once. */
const parts = (page: string, way: RegExp) => [...new Set(page.match(way))];

describe("the landing page's marks", () => {
  it("are pairs, never nested", () => {
    const marks = [...html.matchAll(/<!-- (\/?)way-in:(\w+) -->/g)];
    expect(marks.length).toBeGreaterThan(0);
    for (let i = 0; i < marks.length; i += 2) {
      expect(marks[i]?.[1]).toBe("");
      expect(marks[i + 1]?.[1]).toBe("/");
      expect(marks[i + 1]?.[2]).toBe(marks[i]?.[2]);
    }
  });

  it("leave only the password without Steam", () => {
    expect(parts(without("steam"), STEAM)).toEqual([]);
    expect(parts(without("steam"), PASSWORD)).toHaveLength(4);
  });

  it("leave only Steam without the password", () => {
    expect(parts(without("password"), PASSWORD)).toEqual([]);
    expect(parts(without("password"), STEAM)).toHaveLength(6);
  });
});
