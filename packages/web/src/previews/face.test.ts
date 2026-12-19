import { describe, expect, it, vi } from "vitest";
import type { Item } from "@sortpile/core";
import * as core from "@sortpile/core";
import { hasUnknownPageType, isBareLetterboxd } from "./face.svelte.ts";

const base = { id: "i1", title: "Film" } as unknown as Item;
const letterboxd = "https://letterboxd.com/film/heat-1995/";

describe("isBareLetterboxd", () => {
  it("is true for a Letterboxd Target URL with nothing to show", () => {
    expect(isBareLetterboxd({ ...base, targetUrl: letterboxd })).toBe(true);
  });

  it("is false for another URL, or none", () => {
    expect(
      isBareLetterboxd({ ...base, targetUrl: "https://example.com/" }),
    ).toBe(false);
    expect(isBareLetterboxd(base)).toBe(false);
  });

  it("is false when a preview, manual preview or catalog entry exists", () => {
    const withUrl = { ...base, targetUrl: letterboxd };
    for (const extra of [
      { preview: {} },
      { manualPreview: {} },
      { catalogEntry: {} },
    ])
      expect(
        isBareLetterboxd({ ...withUrl, ...extra } as unknown as Item),
      ).toBe(false);
  });

  it("never normalizes the URL of an Item that has a preview", () => {
    const spy = vi.spyOn(core, "normalizeUrl");
    isBareLetterboxd({
      ...base,
      targetUrl: letterboxd,
      preview: {},
    } as unknown as Item);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("hasUnknownPageType", () => {
  it("needs a Target URL, a page type and no Type", () => {
    const item = {
      ...base,
      targetUrl: "https://example.com/",
      pageType: "Thing",
    } as unknown as Item;
    expect(hasUnknownPageType(item)).toBe(true);
    expect(
      hasUnknownPageType({ ...item, type: "film" } as unknown as Item),
    ).toBe(false);
    expect(hasUnknownPageType({ ...item, targetUrl: undefined })).toBe(false);
    expect(hasUnknownPageType({ ...item, pageType: undefined })).toBe(false);
  });
});
