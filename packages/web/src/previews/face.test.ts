import { describe, expect, it, vi } from "vitest";
import type { Item } from "@sortpile/core";
import * as core from "@sortpile/core";
import {
  bareUnreadableSite,
  EMPTY_PREVIEW_REASON,
  hasUnknownPageType,
  noPreviewReason,
  previewFacts,
} from "./face.svelte.ts";

/** An Item with only the given fields: the functions under test read nothing else. */
function item(fields: Record<string, unknown>): Item {
  return { id: "i1", ...fields } as unknown as Item;
}
const letterboxd = "https://letterboxd.com/film/heat-1995/";

describe("previewFacts", () => {
  const facts = (preview: Record<string, unknown>, fields = {}) =>
    previewFacts(item({ type: "book", preview, ...fields }), preview);

  it("names a book's authors and year before its rating", () => {
    expect(
      facts({
        site: "Open Library",
        authors: ["Frank Herbert"],
        releaseDate: "1965",
        rating: 87,
      }),
    ).toBe("Open Library · Frank Herbert · 1965 · ★\u00a087");
    expect(facts({ site: "S", authors: ["A", "B"] })).toBe("S · A, B");
    expect(facts({ site: "S", authors: ["A", "B", "C"] })).toBe(
      "S · A and 2 others",
    );
  });

  it("shows no year for anything but a book", () => {
    const preview = { site: "TMDB", releaseDate: "1995-12-15" };
    expect(facts(preview, { type: "film" })).toBe("TMDB");
    expect(facts(preview)).toBe("TMDB · 1995");
  });
});

describe("bareUnreadableSite", () => {
  it("is the site of a Letterboxd or Goodreads Target URL with nothing to show", () => {
    expect(bareUnreadableSite(item({ targetUrl: letterboxd }))?.name).toBe(
      "Letterboxd",
    );
    const goodreads = "https://www.goodreads.com/book/show/104.Dune";
    expect(bareUnreadableSite(item({ targetUrl: goodreads }))?.name).toBe(
      "Goodreads",
    );
  });

  it("is IMDb for a title page, on either of its hosts, and none for its other pages", () => {
    for (const host of ["www.imdb.com", "m.imdb.com"])
      expect(
        bareUnreadableSite(
          item({ targetUrl: `https://${host}/title/tt0052520/` }),
        )?.name,
      ).toBe("IMDb");
    expect(
      bareUnreadableSite(item({ targetUrl: "https://www.imdb.com/name/nm1/" })),
    ).toBeUndefined();
  });

  it("is none for another URL, or none", () => {
    expect(
      bareUnreadableSite(item({ targetUrl: "https://example.com/" })),
    ).toBeUndefined();
    expect(bareUnreadableSite(item({ text: "Heat" }))).toBeUndefined();
  });

  it("is none when a preview, manual preview or catalog entry exists", () => {
    for (const extra of [
      { preview: {} },
      { capturedPreview: {} },
      { manualPreview: {} },
      { catalogEntry: {} },
    ])
      expect(
        bareUnreadableSite(item({ targetUrl: letterboxd, ...extra })),
      ).toBeUndefined();
  });

  it("never normalizes the URL of an Item that has a preview", () => {
    const spy = vi.spyOn(core, "normalizeUrl");
    bareUnreadableSite(item({ targetUrl: letterboxd, preview: {} }));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("noPreviewReason", () => {
  const targetUrl = "https://shop.example/lamp";
  const captured = { title: "Lamp", site: "Shop", fetchedAt: 1 };
  const failed = { previewErrors: new Map([[targetUrl, "Blocked."]]) };
  const reason = (fields: Record<string, unknown>) =>
    noPreviewReason(
      item({ targetUrl, metadataMode: "target", ...fields }),
      failed,
    );

  it("is the server's error, or that the page gave nothing", () => {
    expect(reason({})).toBe("Blocked.");
    const blank = { title: " ", site: "Shop", fetchedAt: 1 };
    expect(reason({ preview: blank })).toBe(EMPTY_PREVIEW_REASON);
  });

  it("is none while a captured preview shows, whatever the fetch gave (§18.5)", () => {
    expect(reason({ capturedPreview: captured })).toBeUndefined();
    const blank = { title: "", site: "Shop", fetchedAt: 2 };
    expect(
      reason({ capturedPreview: captured, preview: blank }),
    ).toBeUndefined();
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
