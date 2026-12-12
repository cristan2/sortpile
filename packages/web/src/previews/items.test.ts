import type { FetchedPreview, Item } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { withFetchedPreview } from "./items.ts";

const item = (fields: Partial<Item> = {}): Item =>
  ({
    id: "i",
    createdAt: 0,
    updatedAt: 0,
    targetUrl: "https://example.com/",
    metadataMode: "target",
    providerTags: [],
    userTags: [],
    origins: [],
    inMyPile: true,
    ...fields,
  }) as Item;

const fetched = (pageType?: string): FetchedPreview => ({
  title: "T",
  site: "S",
  fetchedAt: 1,
  ...(pageType !== undefined && { pageType }),
});

describe("withFetchedPreview and the page's type (§5.5.1)", () => {
  it("types an Item with no Type from the table, then from the mappings", () => {
    expect(withFetchedPreview(item(), fetched("Movie")).type).toBe("film");
    const mapped = withFetchedPreview(item(), fetched("Recipe"), {
      Recipe: "other",
    });
    expect(mapped.type).toBe("other");
    expect(mapped.pageType).toBeUndefined();
  });

  it("never changes a Type that is set", () => {
    const typed = withFetchedPreview(item({ type: "book" }), fetched("Movie"));
    expect(typed.type).toBe("book");
    expect(typed.pageType).toBeUndefined();
  });

  it("keeps a page type that is in neither, and drops it when the page gives none", () => {
    const unknown = withFetchedPreview(item(), fetched("Recipe"));
    expect(unknown.type).toBeUndefined();
    expect(unknown.pageType).toBe("Recipe");
    expect(withFetchedPreview(unknown, fetched()).pageType).toBeUndefined();
  });

  it("leaves the page type out of the stored preview", () => {
    expect(withFetchedPreview(item(), fetched("Recipe")).preview).toEqual({
      title: "T",
      site: "S",
      fetchedAt: 1,
    });
  });

  it("leaves a Plain-text Item alone", () => {
    const plain = { ...item(), targetUrl: undefined, text: "hello" } as Item;
    expect(withFetchedPreview(plain, fetched("Movie")).type).toBeUndefined();
  });
});
