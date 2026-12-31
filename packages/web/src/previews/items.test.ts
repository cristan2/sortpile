import {
  BOOK_PREVIEW_MAX_AGE_MS,
  itemPreview,
  PREVIEW_MAX_AGE_MS,
  PRICE_MAX_AGE_MS,
  shownPreview,
  type FetchedPreview,
  type Item,
  type Preview,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { needsPreview, withFetchedPreview } from "./items.ts";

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

describe("withFetchedPreview when the store's Price couldn't be fetched (§5.7.6)", () => {
  const oldPrice = {
    amount: 4499,
    currency: "EUR",
    originalAmount: 4999,
    fetchedAt: 1,
    country: "RO",
  };
  const priced = item({
    preview: {
      title: "Old",
      site: "S",
      price: oldPrice,
      country: "RO",
      fetchedAt: 1,
    },
  });
  const failed: FetchedPreview = {
    title: "T",
    site: "S",
    country: "DE",
    fetchedAt: 5,
    priceFailed: true,
  };

  it("keeps the old Price, with its own date and country, and stores no flag", () => {
    const stored = withFetchedPreview(priced, failed);
    expect(stored.preview).toEqual({
      title: "T",
      site: "S",
      country: "DE",
      fetchedAt: 5,
      price: oldPrice,
    });
  });

  it("drops the old Price when the store answered that it has none", () => {
    const { priceFailed: _, ...answered } = failed;
    void _;
    expect(withFetchedPreview(priced, answered).preview?.price).toBeUndefined();
  });

  it("asks again for a kept Price of another country", () => {
    const stored = withFetchedPreview(priced, failed);
    expect(
      needsPreview(stored, 5, Number.MAX_SAFE_INTEGER, {
        included: true,
        country: "DE",
      }),
    ).toBe(true);
  });
});

describe("needsPreview and the store facts (§12.3)", () => {
  const steam = (preview: Partial<Preview>) =>
    item({
      targetUrl: "https://store.steampowered.com/app/2701030/",
      preview: { title: "T", site: "Steam", fetchedAt: 5, ...preview },
    });
  const needs = (it: Item) => needsPreview(it, 5, Number.MAX_SAFE_INTEGER);

  it("asks at once for a game fetched before a store fact was kept, until it has it", () => {
    const old = steam({ storeFacts: { comingSoon: true } });
    expect(needs(old)).toBe(true);
    const stored = withFetchedPreview(old, {
      title: "T",
      site: "Steam",
      fetchedAt: 5,
      storeFacts: { comingSoon: true, hasDemo: false },
    });
    expect(needs(stored)).toBe(false);
  });

  it("leaves alone a preview of a store that gives no store facts", () => {
    expect(needs(steam({}))).toBe(false);
  });
});

describe("GOG games (§6)", () => {
  const gog = (fields: Partial<Item> = {}): Item =>
    item({
      targetUrl: "https://www.gog.com/en/game/cyberpunk_2077",
      ...fields,
    } as Partial<Item>);
  const page: FetchedPreview = {
    title: "Cyberpunk 2077",
    site: "GOG.com",
    fetchedAt: 1,
    gogProductId: "2093619782",
  };

  it("keeps a GOG page's product id as a hand-added link's catalogQuery, not in its preview", () => {
    const stored = withFetchedPreview(gog(), page);
    expect(stored.catalogQuery).toEqual({ gogProductId: "2093619782" });
    expect(stored.preview).not.toHaveProperty("gogProductId");
  });

  it("leaves a catalogQuery already there, and any page that isn't a GOG game's, alone", () => {
    const fromRow = gog({ catalogQuery: { gogProductId: "1" } });
    expect(withFetchedPreview(fromRow, page).catalogQuery).toEqual({
      gogProductId: "1",
    });
    expect(withFetchedPreview(item(), page).catalogQuery).toBeUndefined();
    expect(
      withFetchedPreview(gog(), { ...page, gogProductId: "x" }).catalogQuery,
    ).toBeUndefined();
  });

  it("fetches a GOG row's fallback preview, never a pack game's row preview", () => {
    const fallback = { title: "LIMBO", site: "GOG.com", fetchedAt: 0 };
    expect(needsPreview(gog({ preview: fallback }), 5000, 1000)).toBe(true);
    const packGame = gog({
      targetUrl:
        "https://www.gog.com/en/game/quest_for_glory#product=1207661323",
      preview: fallback,
    });
    expect(needsPreview(packGame, 5000, 1000)).toBe(false);
  });
});

describe("needsPreview for books", () => {
  const book = (targetUrl: string, fetchedAt?: number) =>
    item({
      type: "book",
      targetUrl,
      ...(fetchedAt === undefined
        ? {}
        : {
            preview: {
              title: "Dune",
              site: "Open Library",
              authors: ["Frank Herbert"],
              fetchedAt,
            },
          }),
    });

  it("never fetches a Goodreads page", () => {
    const goodreads = "https://www.goodreads.com/book/show/104.Dune";
    expect(needsPreview(book(goodreads), 0, PREVIEW_MAX_AGE_MS)).toBe(false);
  });

  it("never fetches an IMDb title page, on either of its hosts", () => {
    for (const host of ["www.imdb.com", "imdb.com", "m.imdb.com"])
      expect(
        needsPreview(
          book(`https://${host}/title/tt0052520/?ref_=x`),
          0,
          PREVIEW_MAX_AGE_MS,
        ),
      ).toBe(false);
    const person = "https://www.imdb.com/name/nm0000134/";
    expect(needsPreview(book(person), 0, PREVIEW_MAX_AGE_MS)).toBe(true);
  });

  it("asks for an Open Library preview again only once the server's is old", () => {
    const work = "https://openlibrary.org/works/OL893414W";
    const needs = (url: string, age: number) =>
      needsPreview(book(url, 0), age, PREVIEW_MAX_AGE_MS);
    expect(needsPreview(book(work), 0, PREVIEW_MAX_AGE_MS)).toBe(true);
    expect(needs(work, BOOK_PREVIEW_MAX_AGE_MS)).toBe(false);
    expect(needs(work, BOOK_PREVIEW_MAX_AGE_MS + 1)).toBe(true);
    expect(needs("https://example.com/", PREVIEW_MAX_AGE_MS + 1)).toBe(true);
  });

  it("asks at the usual age for one with no authors, from before Open Library had a provider", () => {
    const old = item({
      type: "book",
      targetUrl: "https://openlibrary.org/works/OL893414W",
      preview: { title: "Dune", site: "Open Library", fetchedAt: 0 },
    });
    expect(needsPreview(old, PREVIEW_MAX_AGE_MS, PREVIEW_MAX_AGE_MS)).toBe(
      false,
    );
    expect(needsPreview(old, PREVIEW_MAX_AGE_MS + 1, PREVIEW_MAX_AGE_MS)).toBe(
      true,
    );
  });
});

describe("needsPreview for a Share link (§13.2.2)", () => {
  it("is never, as the request would give the server its key", () => {
    const targetUrl = `https://sortpile.example/share/abcDEF1234#${"k".repeat(22)}`;
    expect(needsPreview(item({ targetUrl }), 1, 1)).toBe(false);
  });
});

describe("a captured preview (§18.5)", () => {
  const day = PRICE_MAX_AGE_MS;
  const price = (fetchedAt: number) => ({
    amount: 1000,
    currency: "EUR",
    fetchedAt,
  });
  const captured = (withPrice: boolean): Preview => ({
    title: "Lamp",
    site: "Shop",
    imageUrl: "https://shop.example/lamp.png",
    fetchedAt: 0,
    ...(withPrice ? { price: price(0) } : {}),
  });
  const shop = "https://shop.example/lamp";
  const page = (
    targetUrl: string,
    withPrice: boolean,
    fields: Partial<Item> = {},
  ) =>
    item({
      targetUrl,
      capturedPreview: captured(withPrice),
      ...fields,
    } as Partial<Item>);
  const needs = (it: Item, now: number, included = true) =>
    needsPreview(it, now, PREVIEW_MAX_AGE_MS, { included, country: "RO" });

  it("leaves an unknown site alone until its Price is due", () => {
    expect(needs(page(shop, true), day)).toBe(false);
    expect(needs(page(shop, true), day + 1)).toBe(true);
    expect(needs(page(shop, true), day + 1, false)).toBe(false);
  });

  it("never asks when the page gave no Price", () => {
    expect(needs(page(shop, false), 100 * day)).toBe(false);
  });

  it("asks a page that gave no newer Price again only after the price age", () => {
    const asked = page(shop, true, {
      preview: { title: "Sign in", site: "Shop", fetchedAt: 2 * day },
    });
    expect(needs(asked, 3 * day)).toBe(false);
    expect(needs(asked, 3 * day + 1)).toBe(true);
  });

  it("asks at once for a known service, Humble and Fanatical", () => {
    for (const url of [
      "https://store.steampowered.com/app/620/",
      "https://www.humblebundle.com/store/hades",
      "https://www.fanatical.com/en/game/hades",
    ])
      expect(needs(page(url, false), 0)).toBe(true);
    expect(
      needs(page("https://letterboxd.com/film/heat/", true), 9 * day),
    ).toBe(false);
  });

  it("asks for a custom Metadata URL as for any Item's", () => {
    const custom = page(shop, false, {
      metadataMode: "custom",
      customMetadataUrl: "https://other.example/",
    });
    expect(needs(custom, 0)).toBe(true);
  });

  it("survives a fetch that gives another title and image, and takes its Price", () => {
    const stored = withFetchedPreview(page(shop, true), {
      title: "Sign in",
      site: "shop.example",
      imageUrl: "https://shop.example/logo.png",
      price: price(5),
      fetchedAt: 5,
    });
    expect(itemPreview(stored)).toEqual({
      ...captured(true),
      price: price(5),
    });
    expect(stored.capturedPreview).toEqual(captured(true));
  });

  it("keeps the newer Price it had when a later fetch gives none", () => {
    const answer = { title: "Sign in", site: "Shop" };
    const priced = withFetchedPreview(page(shop, true), {
      ...answer,
      price: { ...price(2 * day), amount: 700 },
      fetchedAt: 2 * day,
    });
    const later = withFetchedPreview(priced, { ...answer, fetchedAt: 4 * day });
    expect(shownPreview(later)?.price).toEqual({
      ...price(2 * day),
      amount: 700,
    });
  });

  it("shows the Store country's Price on Humble, though the captured one is newer", () => {
    const humble = page("https://www.humblebundle.com/store/hades", false, {
      capturedPreview: { ...captured(true), price: price(9) },
    });
    const local = { ...price(5), amount: 700, country: "RO" };
    const stored = withFetchedPreview(humble, { ...fetched(), price: local });
    expect(shownPreview(stored)).toMatchObject({ title: "Lamp", price: local });
  });

  it("keeps the type its page gave, whatever page the server got", () => {
    const chip = page(shop, true, { pageType: "Recipe" });
    expect(withFetchedPreview(chip, fetched()).pageType).toBe("Recipe");
    const typed = withFetchedPreview(page(shop, true), fetched("Movie"));
    expect(typed.type).toBeUndefined();
    expect(typed.pageType).toBeUndefined();
  });

  it("gives way to a known service's fetched preview", () => {
    const steam = page("https://store.steampowered.com/app/620/", true);
    expect(shownPreview(withFetchedPreview(steam, fetched()))?.title).toBe("T");
  });
});
