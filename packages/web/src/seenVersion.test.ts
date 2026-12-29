import { version } from "@sortpile/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserDeviceStorage } from "./deviceStorage.ts";
import {
  isNews,
  loadNews,
  saveSeenVersion,
  SEEN_VERSION_KEY,
} from "./seenVersion.ts";

/** Stands in for the browser's storage, holding `stored` as the seen version. */
function stubStorage(stored: string | null, canWrite = true) {
  const entries = new Map<string, string>();
  if (stored !== null) entries.set(SEEN_VERSION_KEY, stored);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (!canWrite) throw new Error("The storage is full.");
      entries.set(key, value);
    },
    removeItem: (key: string) => entries.delete(key),
  });
  return () => entries.get(SEEN_VERSION_KEY) ?? null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("whether there is news", () => {
  it("is none when the stored version is the app's", () => {
    expect(isNews("1.2.0", "1.2.0", false)).toBe(false);
    expect(isNews("1.2.0", "1.2.0", true)).toBe(false);
  });

  it("is so when another version is stored, newer ones too", () => {
    expect(isNews("1.1.0", "1.2.0", false)).toBe(true);
    expect(isNews("1.3.0", "1.2.0", false)).toBe(true);
    expect(isNews("1.1.0", "1.2.0", true)).toBe(true);
  });

  it("depends on having data when nothing is stored", () => {
    expect(isNews(null, "1.2.0", false)).toBe(true);
    expect(isNews(null, "1.2.0", true)).toBe(false);
  });
});

describe("the seen version", () => {
  it("is stored at once for a new user", () => {
    const stored = stubStorage(null);
    expect(loadNews(true, browserDeviceStorage)).toBe(false);
    expect(stored()).toBe(version);
  });

  it("stays as it was while there is news, until it is marked seen", () => {
    for (const before of [null, "0.0.0"]) {
      const stored = stubStorage(before);
      expect(loadNews(false, browserDeviceStorage)).toBe(true);
      expect(stored()).toBe(before);
      saveSeenVersion(browserDeviceStorage);
      expect(stored()).toBe(version);
      expect(loadNews(false, browserDeviceStorage)).toBe(false);
    }
  });

  it("gives no news when the storage can't be written or read", () => {
    stubStorage("0.0.0", false);
    expect(loadNews(false, browserDeviceStorage)).toBe(false);
    expect(() => saveSeenVersion(browserDeviceStorage)).not.toThrow();
    vi.stubGlobal("localStorage", undefined);
    expect(loadNews(false, browserDeviceStorage)).toBe(false);
    expect(() => saveSeenVersion(browserDeviceStorage)).not.toThrow();
  });
});
