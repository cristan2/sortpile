import { describe, expect, it } from "vitest";
import { formatRuntime, isRuntime } from "./runtime.ts";

describe("formatRuntime (§7.3)", () => {
  it.each([
    [1, "1 min"],
    [45, "45 min"],
    [59, "59 min"],
    [60, "1 h"],
    [61, "1 h 1 min"],
    [120, "2 h"],
    [136, "2 h 16 min"],
    [873, "14 h 33 min"],
  ])("writes %d min as %s", (runtime, text) => {
    expect(formatRuntime(runtime)).toBe(text);
  });
});

it("a runtime is a whole number of minutes from 0 up", () => {
  expect([136, 0, -1, 1.5, NaN, Infinity, "136", null].map(isRuntime)).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
});
