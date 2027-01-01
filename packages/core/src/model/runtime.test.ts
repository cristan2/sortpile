import { describe, expect, it } from "vitest";
import { formatRuntime, isRuntime } from "./runtime.ts";

describe("formatRuntime (§7.3)", () => {
  it.each([
    [1, "1min"],
    [45, "45min"],
    [59, "59min"],
    [60, "1h"],
    [61, "1h 1min"],
    [120, "2h"],
    [136, "2h 16min"],
    [873, "14h 33min"],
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
