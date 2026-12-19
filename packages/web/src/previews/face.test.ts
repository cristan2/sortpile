import { describe, expect, it, vi } from "vitest";
import type { Item } from "@sortpile/core";
import * as core from "@sortpile/core";
import { hasUnknownPageType, isBareLetterboxd } from "./face.svelte.ts";

/** An Item with only the given fields: the functions under test read nothing else. */
function item(fields: Record<string, unknown>): Item {
  return { id: "i1", ...fields } as unknown as Item;
}
const letterboxd = "https://letterboxd.com/film/heat-1995/";

describe("isBareLetterboxd", () => {
  it("is true for a Letterboxd Target URL with nothing to show", () => {
    expect(isBareLetterboxd(item({ targetUrl: letterboxd }))).toBe(true);
  });

  it("is false for another URL, or none", () => {
    expect(isBareLetterboxd(item({ targetUrl: "https://example.com/" }))).toBe(
      false,
    );
    expect(isBareLetterboxd(item({ text: "Heat" }))).toBe(false);
  });

  it("is false when a preview, manual preview or catalog entry exists", () => {
    for (const extra of [
      { preview: {} },
      { manualPreview: {} },
      { catalogEntry: {} },
    ])
      expect(isBareLetterboxd(item({ targetUrl: letterboxd, ...extra }))).toBe(
        false,
      );
  });

  it("never normalizes the URL of an Item that has a preview", () => {
    const spy = vi.spyOn(core, "normalizeUrl");
    isBareLetterboxd(item({ targetUrl: letterboxd, preview: {} }));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("hasUnknownPageType", () => {
  it("needs a Target URL, a page type and no Type", () => {
    const fields = { targetUrl: "https://example.com/", pageType: "Thing" };
    expect(hasUnknownPageType(item(fields))).toBe(true);
    expect(hasUnknownPageType(item({ ...fields, type: "film" }))).toBe(false);
    expect(hasUnknownPageType(item({ text: "x", pageType: "Thing" }))).toBe(
      false,
    );
    expect(hasUnknownPageType(item({ targetUrl: fields.targetUrl }))).toBe(
      false,
    );
  });
});
