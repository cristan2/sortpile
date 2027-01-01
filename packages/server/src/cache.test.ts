import {
  BOOK_PREVIEW_MAX_AGE_MS,
  PRICE_MAX_AGE_MS,
  type FetchedPreview,
} from "@sortpile/core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FAILURE_FRESH_MS,
  FRESH_MS,
  MetadataCache,
  previewFreshMs,
  UncachedError,
} from "./cache.ts";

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

  it("keeps a preview with a Price only as long as the Price", () => {
    let time = 1_000_000;
    const cache = new MetadataCache<FetchedPreview>({
      path: ":memory:",
      now: () => time,
      freshMsOf: previewFreshMs,
    });
    const price = { amount: 3599, currency: "RON", fetchedAt: time };
    cache.put("priced", {
      ok: true,
      preview: { title: "A", site: "s", fetchedAt: time, price },
    });
    cache.put("plain", {
      ok: true,
      preview: { title: "B", site: "s", fetchedAt: time },
    });
    // A Price that couldn't be fetched: asked again at once.
    cache.put("failed", {
      ok: true,
      preview: { title: "D", site: "s", fetchedAt: time, priceFailed: true },
    });
    expect(cache.get("failed")).toBeUndefined();
    // Fetched before `hasDemo` was kept: asked again at once. With it, false or true, it is as fresh as any.
    const facts = { earlyAccess: false, comingSoon: true };
    const steam = { title: "E", site: "Steam", fetchedAt: time, country: "RO" };
    cache.put("old facts", {
      ok: true,
      preview: { ...steam, storeFacts: facts },
    });
    expect(cache.get("old facts")).toBeUndefined();
    cache.put("all facts", {
      ok: true,
      preview: { ...steam, storeFacts: { ...facts, hasDemo: false } },
    });
    expect(cache.get("all facts")).toBeDefined();
    // Answered for a Store country without a Price: the store may have one tomorrow.
    cache.put("unpriced", {
      ok: true,
      preview: { title: "C", site: "s", fetchedAt: time, country: "RO" },
    });
    time += PRICE_MAX_AGE_MS - 1;
    expect(cache.get("priced")).toBeDefined();
    expect(cache.get("unpriced")).toBeDefined();
    time += 1;
    expect(cache.get("priced")).toBeUndefined();
    expect(cache.get("unpriced")).toBeUndefined();
    expect(cache.get("plain")).toBeDefined();
  });

  it("asks again at once for a TMDB film from before its runtime was kept, and for no other page", () => {
    let time = 1_000_000;
    const cache = new MetadataCache<FetchedPreview>({
      path: ":memory:",
      now: () => time,
      freshMsOf: previewFreshMs,
    });
    const preview = { title: "A", site: "TMDB", fetchedAt: time };
    cache.put("tmdb:movie:1", { ok: true, preview });
    cache.put("tmdb:movie:2", {
      ok: true,
      preview: { ...preview, runtime: 0 },
    });
    cache.put("url:themoviedb.org/tv/1399", { ok: true, preview });
    expect(cache.get("tmdb:movie:1")).toBeUndefined();
    time += FRESH_MS - 1;
    expect(cache.get("tmdb:movie:2")).toBeDefined();
    expect(cache.get("url:themoviedb.org/tv/1399")).toBeDefined();
    time += 1;
    expect(cache.get("tmdb:movie:2")).toBeUndefined();
  });

  it("keeps a book's preview for 90 days, under its Open Library key only", () => {
    let time = 1_000_000;
    const cache = new MetadataCache<FetchedPreview>({
      path: ":memory:",
      now: () => time,
      freshMsOf: previewFreshMs,
    });
    const preview = { title: "Dune", site: "Open Library", fetchedAt: time };
    cache.put("openlibrary:work:OL893414W", { ok: true, preview });
    cache.put("url:openlibrary.org/about", { ok: true, preview });
    time += FRESH_MS;
    expect(cache.get("url:openlibrary.org/about")).toBeUndefined();
    time += BOOK_PREVIEW_MAX_AGE_MS - FRESH_MS - 1;
    expect(cache.get("openlibrary:work:OL893414W")).toBeDefined();
    time += 1;
    expect(cache.get("openlibrary:work:OL893414W")).toBeUndefined();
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

  it("shares one failed load between concurrent calls, then lets it go", async () => {
    const { cache, advance } = setup();
    let calls = 0;
    let fail!: (error: Error) => void;
    const gate = new Promise<never>((_resolve, reject) => (fail = reject));
    const load = () => {
      calls++;
      return gate;
    };
    const first = cache.getOrFetch("a", load);
    const second = cache.getOrFetch("a", load);
    fail(new Error("boom"));
    expect(await first).toEqual({ ok: false, error: "boom" });
    expect(await second).toEqual({ ok: false, error: "boom" });
    expect(calls).toBe(1);
    advance(FAILURE_FRESH_MS);
    await cache.getOrFetch("a", load);
    expect(calls).toBe(2);
  });

  it("doesn't cache an UncachedError, and shares it with concurrent calls", async () => {
    const { cache } = setup();
    let calls = 0;
    const load = async (): Promise<{ title: string }> => {
      calls++;
      throw new UncachedError("busy");
    };
    const [first, second] = await Promise.all([
      cache.getOrFetch("a", load),
      cache.getOrFetch("a", load),
    ]);
    const busy = { ok: false, error: "busy", uncached: true };
    expect(first).toEqual(busy);
    expect(second).toEqual(busy);
    expect(cache.get("a")).toBeUndefined();
    expect(await cache.getOrFetch("a", load)).toEqual(busy);
    expect(calls).toBe(2);
  });

  it("calls load before getOrFetch returns", () => {
    const { cache } = setup();
    let called = false;
    void cache.getOrFetch("a", async () => {
      called = true;
      return { title: "A" };
    });
    expect(called).toBe(true);
  });

  it("never stores or returns the query string of a URL in an error", async () => {
    const { cache } = setup();
    const message =
      "GET https://example.test/api?key=SECRET&steamid=1 failed, then /retry?key=SECRET";
    const clean = {
      ok: false,
      error: "GET https://example.test/api failed, then /retry",
    };
    expect(
      await cache.getOrFetch("a", () => Promise.reject(new Error(message))),
    ).toEqual(clean);
    expect(cache.get("a")).toEqual(clean);
    cache.put("b", { ok: false, error: message });
    expect(cache.get("b")).toEqual(clean);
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

describe("MetadataCache: the cap on its rows", () => {
  const entry = { ok: true, preview: { title: "t" } } as const;
  const has = (cache: MetadataCache, i: number) =>
    cache.peek(`key ${i}`) !== undefined;

  it("deletes the rows fetched longest ago, and keeps the newest", () => {
    let time = 0;
    const cache = new MetadataCache({
      path: ":memory:",
      now: () => time,
      maxRows: 10,
      writesPerTrim: 5,
      trimBatchRows: 8,
    });
    for (let i = 0; i < 10; i++) {
      time = i;
      cache.put(`key ${i}`, entry);
    }
    // Written again, so it is no longer among the oldest.
    time = 10;
    cache.put("key 0", entry);
    for (let i = 11; i < 104; i++) {
      time = i;
      cache.put(`key ${i}`, entry);
      const rows = Array.from({ length: i + 1 }, (_, n) => has(cache, n));
      // At most the writes since the last look over the cap.
      expect(rows.filter(Boolean).length).toBeLessThan(10 + 5);
      expect(rows.slice(-10).every((kept, n) => kept || i - 9 + n === 10)).toBe(
        true,
      );
    }
    expect(has(cache, 0)).toBe(false);
    cache.close();
  });

  it("deletes the oldest rows too when large ones pass the cap in bytes", () => {
    let time = 0;
    const cache = new MetadataCache({
      path: ":memory:",
      now: () => time,
      maxBytes: 400_000,
      writesPerTrim: 5,
      trimBatchRows: 10,
    });
    const large = { ok: true, preview: { title: "t".repeat(10_000) } } as const;
    for (; time < 300; time++) cache.put(`key ${time}`, large);
    const kept = Array.from({ length: 300 }, (_, i) => i).filter((i) =>
      has(cache, i),
    );
    // A row takes 10 to 12 kB, and at most the writes between two looks pass the cap.
    expect(kept.length).toBeLessThanOrEqual(40 + 5);
    expect(kept.length).toBeGreaterThan(15);
    expect(kept[0]).toBe(300 - kept.length);
    cache.close();
  });

  it("brings an oversized file back to the cap, a batch with each write", () => {
    const path = join(mkdtempSync(join(tmpdir(), "sortpile-cache-")), "c.db");
    let time = 0;
    const now = () => time;
    const before = new MetadataCache({ path, now });
    for (; time < 30; time++) before.put(`key ${time}`, entry);
    before.close();

    // Two caches on the file, as the server opens it: together they delete no more than the excess.
    const options = { path, now, maxRows: 10, trimBatchRows: 4 };
    const caches = [new MetadataCache(options), new MetadataCache(options)];
    for (; time < 50; time++)
      caches[time % 2]!.put(`key ${time}`, { ...entry });
    const kept = Array.from({ length: 50 }, (_, i) => i).filter((i) =>
      has(caches[0]!, i),
    );
    expect(kept.length).toBeGreaterThanOrEqual(10);
    expect(kept).toEqual(
      Array.from({ length: kept.length }, (_, i) => 50 - kept.length + i),
    );
    // What is left over the cap is the writes since the last trim of each cache.
    const last = new MetadataCache(options);
    last.put("key 49", entry);
    last.put("key 49", entry);
    last.put("key 49", entry);
    expect(
      Array.from({ length: 50 }, (_, i) => has(last, i)).filter(Boolean),
    ).toHaveLength(10);
    for (const cache of [...caches, last]) cache.close();
    rmSync(dirname(path), { recursive: true });
  });
});
