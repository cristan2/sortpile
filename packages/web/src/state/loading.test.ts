import type { Item } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { LoadingTracker } from "./loading.ts";
import type { Pile } from "./piles.ts";

const item = (id: string) => ({ id }) as Item;
const pile = (id: string, ...ids: string[]): Pile => ({
  id,
  name: id,
  items: ids.map(item),
});

describe("LoadingTracker", () => {
  it("counts the waiting Items, and none when nothing waits", () => {
    const tracker = new LoadingTracker();
    const waiting = new Set(["a", "b"]);
    const piles = [pile("p", "a", "b", "c"), pile("q", "c")];
    expect(tracker.update(piles, (i) => waiting.has(i.id))).toEqual(
      new Map([["p", { loaded: 0, total: 2 }]]),
    );
    waiting.delete("a");
    expect(tracker.update(piles, (i) => waiting.has(i.id)).get("p")).toEqual({
      loaded: 1,
      total: 2,
    });
    waiting.clear();
    expect(tracker.update(piles, (i) => waiting.has(i.id)).size).toBe(0);
  });

  it("grows the total when more Items wait, and starts over after the bar goes", () => {
    const tracker = new LoadingTracker();
    const piles = [pile("p", "a", "b", "c")];
    tracker.update(piles, (i) => i.id === "a");
    expect(tracker.update(piles, (i) => i.id !== "c").get("p")).toEqual({
      loaded: 0,
      total: 2,
    });
    expect(tracker.update(piles, (i) => i.id === "b").get("p")).toEqual({
      loaded: 1,
      total: 2,
    });
    tracker.update(piles, () => false);
    expect(tracker.update(piles, (i) => i.id === "c").get("p")).toEqual({
      loaded: 0,
      total: 1,
    });
  });

  it("counts an Item in each Pile that holds it", () => {
    const tracker = new LoadingTracker();
    const result = tracker.update([pile("p", "a"), pile("q", "a")], () => true);
    expect(result.get("p")?.total).toBe(1);
    expect(result.get("q")?.total).toBe(1);
  });
});
