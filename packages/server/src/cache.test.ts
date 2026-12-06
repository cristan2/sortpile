import { describe, expect, it } from "vitest";
import { FAILURE_FRESH_MS, FRESH_MS, MetadataCache } from "./cache.ts";

function setup() {
  let time = 1_000_000;
  const cache = new MetadataCache<{ title: string }>({
    path: ":memory:",
    now: () => time,
  });
  return { cache, advance: (ms: number) => (time += ms) };
}

describe("MetadataCache", () => {
  it("returns undefined for a missing key", () => {
    expect(setup().cache.get("a")).toBeUndefined();
  });

  it("returns a fresh preview and drops it after the fresh time", () => {
    const { cache, advance } = setup();
    cache.put("a", { ok: true, preview: { title: "A" } });
    advance(FRESH_MS - 1);
    expect(cache.get("a")).toEqual({ ok: true, preview: { title: "A" } });
    advance(1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("keeps a failure for a shorter time than a preview", () => {
    const { cache, advance } = setup();
    cache.put("a", { ok: false, error: "404" });
    advance(FAILURE_FRESH_MS - 1);
    expect(cache.get("a")).toEqual({ ok: false, error: "404" });
    advance(1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("replaces an entry on a second put", () => {
    const { cache } = setup();
    cache.put("a", { ok: false, error: "x" });
    cache.put("a", { ok: true, preview: { title: "A" } });
    expect(cache.get("a")).toEqual({ ok: true, preview: { title: "A" } });
  });

  it("caches a failed fetch so the next call does not fetch again", async () => {
    const { cache } = setup();
    let calls = 0;
    const failing = () => {
      calls++;
      return Promise.reject(new Error("boom"));
    };
    expect(await cache.getOrFetch("a", failing)).toEqual({
      ok: false,
      error: "boom",
    });
    expect(await cache.getOrFetch("a", failing)).toEqual({
      ok: false,
      error: "boom",
    });
    expect(calls).toBe(1);
  });

  it("coalesces requests in flight for the same key", async () => {
    const { cache } = setup();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetch = async () => {
      calls++;
      await gate;
      return { title: "A" };
    };
    const first = cache.getOrFetch("a", fetch);
    const second = cache.getOrFetch("a", fetch);
    release();
    expect(await first).toEqual({ ok: true, preview: { title: "A" } });
    expect(await second).toEqual({ ok: true, preview: { title: "A" } });
    expect(calls).toBe(1);
  });

  it("fetches again once a stale entry has expired", async () => {
    const { cache, advance } = setup();
    let calls = 0;
    const fetch = () => Promise.resolve({ title: String(++calls) });
    await cache.getOrFetch("a", fetch);
    advance(FRESH_MS);
    expect(await cache.getOrFetch("a", fetch)).toEqual({
      ok: true,
      preview: { title: "2" },
    });
  });
});
