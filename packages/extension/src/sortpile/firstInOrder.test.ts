import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { firstInOrder } from "./firstInOrder.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const after = <T>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(resolve, ms, value));

/** What it gives, and after how long. */
async function timed(...answers: Promise<string | undefined>[]) {
  const start = Date.now();
  const first = firstInOrder(answers, 500).then((value) => [
    value,
    Date.now() - start,
  ]);
  await vi.runAllTimersAsync();
  return first;
}

it("waits for the first, though a later one is faster", async () => {
  expect(await timed(after(100, "a"), after(10, "b"))).toEqual(["a", 100]);
});

it("passes over one that has nothing, or takes too long", async () => {
  expect(await timed(after(20, undefined), after(10, "b"))).toEqual(["b", 20]);
  expect(await timed(after(3000, "a"), after(10, "b"))).toEqual(["b", 500]);
});

it("takes one that comes late when no other has anything", async () => {
  expect(await timed(after(2000, "a"), after(10, undefined))).toEqual([
    "a",
    2000,
  ]);
  expect(await timed(after(3000, undefined), after(700, "b"))).toEqual([
    "b",
    700,
  ]);
});

it("gives undefined when none has anything", async () => {
  expect(await timed()).toEqual([undefined, 0]);
  expect(await timed(after(3000, undefined))).toEqual([undefined, 3000]);
});
