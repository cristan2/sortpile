import {
  apply,
  BOOK_PREVIEW_MAX_AGE_MS,
  emptyState,
  itemPreview,
  NEVER_FETCHED,
  PREVIEW_MAX_AGE_MS,
  PRICE_MAX_AGE_MS,
  sequentialIds,
  type CatalogEntry,
  type FetchedPreview,
  type Item,
  type Preview,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { itemsWithEntries, neededQueryKey } from "../catalog/items.ts";
import {
  itemsWithPreviews,
  needsPreview,
  withFetchedPreview,
} from "./items.ts";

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
    ownPileId: "my-pile",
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

describe("needsPreview and a film's runtime (§12.3)", () => {
  const MAX_AGE = 100;
  const FILM = "https://www.themoviedb.org/movie/949-heat";
  const page = (targetUrl: string, preview: Partial<Preview> = {}) =>
    item({
      targetUrl,
      preview: { title: "T", site: "TMDB", fetchedAt: 5, ...preview },
    });

  it("asks at once for a film fetched before the runtime was kept, until it has it, or TMDB has none", () => {
    expect(needsPreview(page(FILM), 5, MAX_AGE)).toBe(true);
    for (const runtime of [170, 0]) {
      const stored = page(FILM, { runtime });
      expect(needsPreview(stored, 5 + MAX_AGE, MAX_AGE)).toBe(false);
      expect(needsPreview(stored, 6 + MAX_AGE, MAX_AGE)).toBe(true);
    }
  });

  it("asks for a Letterboxd film's in catalog mode, by its catalog entry", () => {
    const film = {
      ...page("https://letterboxd.com/film/heat-1995/"),
      metadataMode: "catalog",
      catalogEntry: { catalog: "tmdb", id: "949", url: FILM },
    } as Item;
    expect(needsPreview(film, 5, MAX_AGE)).toBe(true);
  });

  it("leaves alone a TMDB series page, which never gets one, and other sites' pages", () => {
    for (const url of [
      "https://www.themoviedb.org/tv/1399",
      "https://example.com/?from=themoviedb.org/movie/949",
    ])
      expect(needsPreview(page(url), 5, MAX_AGE)).toBe(false);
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

describe("an Item added from a page (§18.5)", () => {
  const day = PRICE_MAX_AGE_MS;
  const price = { amount: 1000, currency: "EUR", fetchedAt: 0 };
  const read: Preview = {
    title: "Lamp",
    site: "Shop",
    imageUrl: "https://shop.example/lamp.png",
    price,
    fetchedAt: 0,
  };
  const lamp = item({
    targetUrl: "https://shop.example/lamp",
    manualPreview: { title: "Lamp", imageUrl: "https://shop.example/lamp.png" },
    preview: read,
  } as Partial<Item>);
  const signIn: FetchedPreview = {
    title: "Sign in",
    site: "shop.example",
    imageUrl: "https://shop.example/logo.png",
    fetchedAt: 2 * day,
  };
  const needs = (it: Item, now: number) =>
    needsPreview(it, now, PREVIEW_MAX_AGE_MS, {
      included: true,
      country: "RO",
    });

  it("is asked for its Price once that is due, not at once", () => {
    expect(needs(lamp, day)).toBe(false);
    expect(needs(lamp, day + 1)).toBe(true);
  });

  it("keeps its title, image and Price through a fetch that gives another page", () => {
    const stored = withFetchedPreview(lamp, signIn);
    expect(itemPreview(stored)).toMatchObject({
      title: "Lamp",
      imageUrl: "https://shop.example/lamp.png",
      price,
    });
  });

  it("takes a newer Price, and keeps that one in turn", () => {
    const newer = { ...price, amount: 700, fetchedAt: 2 * day };
    const priced = withFetchedPreview(lamp, { ...signIn, price: newer });
    expect(priced.preview?.price).toEqual(newer);
    const later = withFetchedPreview(priced, { ...signIn, fetchedAt: 4 * day });
    expect(later.preview?.price).toEqual(newer);
  });

  it("drops the Price of a known service, a custom Metadata URL or a Source's Item that gives none", () => {
    for (const fields of [
      { targetUrl: "https://store.steampowered.com/app/620/" },
      { originalSourceId: "source" },
      {
        metadataMode: "custom",
        customMetadataUrl: "https://other.example/",
      },
    ] as Partial<Item>[])
      expect(
        withFetchedPreview({ ...lamp, ...fields } as Item, signIn).preview,
      ).not.toHaveProperty("price");
  });

  it("is asked for at once when it holds the page's only until the lookup answers", () => {
    const portal = item({
      targetUrl: "https://store.steampowered.com/app/620/",
      preview: { ...read, fetchedAt: NEVER_FETCHED },
    } as Partial<Item>);
    const now = Date.UTC(2026, 0, 1);
    expect(needs(portal, now)).toBe(true);
    expect(
      itemPreview(withFetchedPreview(portal, { ...signIn, title: "Portal 2" })),
    ).toEqual({ ...signIn, title: "Portal 2" });
  });

  it("shows a Letterboxd page's until TMDB's preview comes, not only until the match", () => {
    const { state } = apply(
      emptyState(),
      {
        kind: "addPage",
        id: "film",
        targetUrl: "https://letterboxd.com/film/arrival-2016/",
        preview: { title: "Arrival", site: "Letterboxd", fetchedAt: day },
      },
      { newId: sequentialIds(), now: () => day },
    );
    const url = "https://www.themoviedb.org/movie/329865";
    const entry: CatalogEntry = { catalog: "tmdb", id: "329865", url };
    const matched = itemsWithEntries(
      state,
      new Map([[neededQueryKey(state.items["film"]!)!, entry]]),
    );
    expect(matched["film"]?.catalogEntry).toEqual(entry);
    expect(itemPreview(matched["film"]!)?.title).toBe("Arrival");
    const now = Date.UTC(2026, 0, 1);
    expect(needs(matched["film"]!, now)).toBe(true);
    const tmdb = { title: "Arrival (2016)", site: "TMDB", fetchedAt: now };
    expect(
      itemsWithPreviews({ ...state, items: matched }, new Map([[url, tmdb]]))[
        "film"
      ]?.preview,
    ).toEqual(tmdb);
  });
});
