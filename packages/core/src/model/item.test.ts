import { describe, expect, it } from "vitest";
import { createIdGenerator, ID_LENGTH, sequentialIds } from "./ids.ts";
import { itemPreview, itemSite, metadataUrl, parseLines } from "./item.ts";
import type { Item } from "./types.ts";

describe("parseLines", () => {
  it("makes one Item per line, trimmed, skipping blank lines", () => {
    expect(parseLines("  Hades \n\n\t\nOuter Wilds\r\n  \r\nCeleste")).toEqual([
      { text: "Hades" },
      { text: "Outer Wilds" },
      { text: "Celeste" },
    ]);
  });

  it("detects http:// and https:// URLs, in any case", () => {
    expect(
      parseLines(
        "https://store.steampowered.com/app/1145360/\n  http://example.com/x\nHTTPS://A.B\nftp://x.y\nsee https://x.y",
      ),
    ).toEqual([
      { targetUrl: "https://store.steampowered.com/app/1145360/" },
      { targetUrl: "http://example.com/x" },
      { targetUrl: "HTTPS://A.B" },
      { text: "ftp://x.y" },
      { text: "see https://x.y" },
    ]);
  });

  it("returns nothing for blank text", () => {
    expect(parseLines(" \n \n")).toEqual([]);
  });
});

describe("metadataUrl", () => {
  const base = {
    id: "i",
    createdAt: 0,
    updatedAt: 0,
    providerTags: [],
    userTags: [],
    origins: [],
    ownPileId: "my-pile",
  };
  const target = "https://store.steampowered.com/app/1/";
  const catalogEntry = {
    catalog: "igdb" as const,
    id: "7",
    url: "https://www.igdb.com/games/x",
  };

  it("follows metadataMode", () => {
    const item = (fields: Partial<Item>): Item =>
      ({
        ...base,
        targetUrl: target,
        metadataMode: "target",
        ...fields,
      }) as Item;
    expect(metadataUrl(item({}))).toBe(target);
    expect(metadataUrl(item({ metadataMode: "catalog", catalogEntry }))).toBe(
      catalogEntry.url,
    );
    expect(metadataUrl(item({ metadataMode: "catalog" }))).toBe(target);
    expect(
      metadataUrl(
        item({ metadataMode: "custom", customMetadataUrl: "https://x.y/" }),
      ),
    ).toBe("https://x.y/");
  });

  it("is undefined for a Plain-text Item", () => {
    expect(
      metadataUrl({ ...base, text: "Hades", metadataMode: "target" }),
    ).toBeUndefined();
  });
});

describe("itemSite", () => {
  const base = {
    id: "i",
    createdAt: 0,
    updatedAt: 0,
    providerTags: [],
    userTags: [],
    origins: [],
    ownPileId: "my-pile",
  };
  const letterboxd = "https://letterboxd.com/film/arrival-2016/";
  const tmdb = "https://www.themoviedb.org/movie/329865";
  const tmdbPreview = { title: "Arrival", site: "TMDB", fetchedAt: 1 };
  const item = (fields: Partial<Item>): Item =>
    ({
      ...base,
      targetUrl: letterboxd,
      metadataMode: "target",
      ...fields,
    }) as Item;

  it("keeps the preview's site in target mode", () => {
    expect(
      itemSite(
        item({ preview: { title: "T", site: "Letterboxd", fetchedAt: 1 } }),
      ),
    ).toBe("Letterboxd");
    expect(
      itemSite(
        item({
          targetUrl: "https://example.com/x",
          preview: { title: "T", site: "Example Store", fetchedAt: 1 },
        }),
      ),
    ).toBe("Example Store");
    expect(itemSite(item({}))).toBeUndefined();
  });

  it("keeps the preview's site in catalog mode with no catalog entry, whose Metadata URL is the Target URL", () => {
    expect(
      itemSite(
        item({
          metadataMode: "catalog",
          preview: { title: "T", site: "Letterboxd", fetchedAt: 1 },
        }),
      ),
    ).toBe("Letterboxd");
  });

  it("names the Target URL's site in catalog mode, not the catalog's", () => {
    expect(
      itemSite(
        item({
          metadataMode: "catalog",
          catalogEntry: { catalog: "tmdb", id: "329865", url: tmdb },
          preview: tmdbPreview,
        }),
      ),
    ).toBe("Letterboxd");
  });

  it("names the Target URL's site in custom mode, even before a preview", () => {
    expect(
      itemSite(
        item({
          targetUrl: "https://www.amazon.com/dp/B0",
          metadataMode: "custom",
          customMetadataUrl: tmdb,
          preview: tmdbPreview,
        }),
      ),
    ).toBe("amazon.com");
    expect(
      itemSite(item({ metadataMode: "custom", customMetadataUrl: tmdb })),
    ).toBe("Letterboxd");
  });

  it("never names the catalog's site when the Target URL has no site of its own", () => {
    expect(
      itemSite(
        item({
          targetUrl: "ftp://example.com/arrival",
          metadataMode: "catalog",
          catalogEntry: { catalog: "tmdb", id: "329865", url: tmdb },
          preview: tmdbPreview,
        }),
      ),
    ).toBeUndefined();
  });

  it("names each known site of §5.2 by its one name", () => {
    const sites: [string, string][] = [
      ["https://store.steampowered.com/app/620/Portal_2/", "Steam"],
      ["https://www.gog.com/en/game/portal_2", "GOG"],
      ["https://letterboxd.com/film/arrival-2016/", "Letterboxd"],
      ["https://boxd.it/aBcD", "Letterboxd"],
      [tmdb, "TMDB"],
      ["https://www.igdb.com/games/portal-2", "IGDB"],
    ];
    for (const [targetUrl, site] of sites) {
      expect(
        itemSite(
          item({
            targetUrl,
            metadataMode: "custom",
            customMetadataUrl: "https://example.com/other",
            preview: { title: "T", site: "example.com", fetchedAt: 1 },
          }),
        ),
      ).toBe(site);
    }
  });

  it("has no site for a Plain-text Item", () => {
    expect(
      itemSite({ ...base, text: "Hades", metadataMode: "target" }),
    ).toBeUndefined();
  });
});

describe("ids", () => {
  it("generates nanoid-style ids from random bytes", () => {
    let seed = 0;
    const next = createIdGenerator((n) =>
      Uint8Array.from({ length: n }, () => (seed = (seed * 31 + 7) % 256)),
    );
    const a = next();
    const b = next();
    expect(a).toMatch(new RegExp(`^[A-Za-z0-9_-]{${ID_LENGTH}}$`));
    expect(a).not.toBe(b);
  });

  it("generates sequential ids for tests", () => {
    const next = sequentialIds("x");
    expect([next(), next()]).toEqual(["x1", "x2"]);
  });
});

describe("itemPreview", () => {
  const book = (fields: Partial<Item>): Item =>
    ({
      id: "i",
      createdAt: 0,
      updatedAt: 0,
      providerTags: [],
      userTags: [],
      origins: [],
      ownPileId: "my-pile",
      targetUrl: "https://www.goodreads.com/book/show/1371",
      metadataMode: "catalog",
      rowTitle: { title: "The Iliad", authors: ["Homer"] },
      ...fields,
    }) as Item;
  const preview = {
    title: "Ἰλιάς",
    site: "Open Library",
    authors: ["Ὅμηρος"],
    imageUrl: "https://covers.openlibrary.org/b/id/1-M.jpg",
    fetchedAt: 1,
  };

  it("shows a row's title and authors over the fetched ones, and keeps the rest", () => {
    expect(itemPreview(book({ preview }))).toEqual({
      ...preview,
      title: "The Iliad",
      authors: ["Homer"],
    });
  });

  it("shows them with no preview, with the Target URL's site", () => {
    expect(itemPreview(book({}))).toEqual({
      title: "The Iliad",
      authors: ["Homer"],
    });
    expect(itemSite(book({}))).toBe("Goodreads");
  });

  it("shows a manual title, and a custom Metadata URL's, over the row's", () => {
    const manualPreview = { title: "Mine" };
    expect(itemPreview(book({ preview, manualPreview })).title).toBe("Mine");
    const custom = {
      metadataMode: "custom",
      customMetadataUrl: "https://example.com/iliad",
    } as const;
    expect(itemPreview(book({ ...custom, preview }))).toEqual(preview);
    expect(itemPreview(book(custom)).title).toBe("The Iliad");
  });
});
