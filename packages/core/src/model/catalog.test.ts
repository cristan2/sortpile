import { describe, expect, it } from "vitest";
import {
  catalogOfType,
  imdbIdOfUrl,
  handAddedMetadataMode,
  letterboxdQueryOfUrl,
  neededCatalogQuery,
  typeOfUrl,
} from "./catalog.ts";
import type { Item } from "./types.ts";

describe("typeOfUrl", () => {
  it.each([
    ["https://store.steampowered.com/app/620/Portal_2/", "game"],
    ["https://www.gog.com/en/game/hades", "game"],
    ["https://www.igdb.com/games/hades--1", "game"],
    ["https://letterboxd.com/film/arrival-2016/", "film"],
    ["https://boxd.it/aAbB", "film"],
    ["https://www.themoviedb.org/movie/603-the-matrix", "film"],
    ["https://www.imdb.com/title/tt0816692/", "film"],
    ["https://m.imdb.com/title/tt0816692/?ref_=x", "film"],
  ])("reads %s as a %s", (url, type) => {
    expect(typeOfUrl(url)).toBe(type);
  });

  it.each([
    "https://example.com/a",
    "https://store.steampowered.com/search",
    "https://www.imdb.com/name/nm0000158/",
    "https://www.igdb.com/companies/x",
    "ftp://store.steampowered.com/app/620",
    "not a url",
  ])("implies no Type for %s", (url) => {
    expect(typeOfUrl(url)).toBeUndefined();
  });
});

describe("imdbIdOfUrl", () => {
  it("reads the title id of an IMDb title page, lower-case", () => {
    expect(imdbIdOfUrl("https://www.imdb.com/title/TT0816692/reviews")).toBe(
      "tt0816692",
    );
    expect(imdbIdOfUrl("https://imdb.com/title/tt12345678")).toBe("tt12345678");
  });

  it("refuses other pages and hosts", () => {
    expect(imdbIdOfUrl("https://www.imdb.com/title/")).toBeUndefined();
    expect(imdbIdOfUrl("https://www.imdb.com/title/abc")).toBeUndefined();
    expect(imdbIdOfUrl("https://example.com/title/tt0816692")).toBeUndefined();
  });
});

describe("catalogOfType", () => {
  it("gives TMDB for films, IGDB for games, and none for the rest", () => {
    expect(catalogOfType("film")).toBe("tmdb");
    expect(catalogOfType("game")).toBe("igdb");
    expect(catalogOfType("book")).toBeUndefined();
    expect(catalogOfType("product")).toBeUndefined();
    expect(catalogOfType(undefined)).toBeUndefined();
  });
});

describe("letterboxdQueryOfUrl", () => {
  it.each([
    ["https://letterboxd.com/film/Heat-1995/", { letterboxdSlug: "heat-1995" }],
    [
      "https://www.letterboxd.com/film/heat-1995/reviews/",
      { letterboxdSlug: "heat-1995" },
    ],
    [
      "https://letterboxd.com/film/film:80033/",
      { letterboxdSlug: "film:80033" },
    ],
    [
      "https://letterboxd.com/cristan/film/the-post-2017/",
      { letterboxdSlug: "the-post-2017" },
    ],
    [
      "https://letterboxd.com/cristan/film/the-post-2017/1/",
      { letterboxdSlug: "the-post-2017" },
    ],
    ["https://boxd.it/2bG8", { boxdCode: "2bG8" }],
    ["https://letterboxd.com/ana/watchlist/", undefined],
    ["https://letterboxd.com/film/a%22b/", undefined],
    ["https://boxd.it/a-b", undefined],
    ["https://www.imdb.com/title/tt0113277/", undefined],
    ["Heat", undefined],
  ])("reads %s", (url, query) => {
    expect(letterboxdQueryOfUrl(url)).toEqual(query);
  });
});

describe("handAddedMetadataMode", () => {
  it.each([
    ["https://www.imdb.com/title/tt0113277/", "catalog"],
    ["https://letterboxd.com/film/heat-1995/", "catalog"],
    ["https://boxd.it/2bg8", "catalog"],
    ["https://www.imdb.com/name/nm0000134/", "target"],
    ["https://www.themoviedb.org/movie/949", "target"],
    ["https://store.steampowered.com/app/620/", "target"],
    [undefined, "target"],
  ])("gives %s the mode %s", (url, mode) => {
    expect(handAddedMetadataMode(url)).toBe(mode);
  });
});

describe("neededCatalogQuery", () => {
  const item = (fields: Record<string, unknown>): Item =>
    ({
      id: "i",
      createdAt: 1,
      updatedAt: 1,
      metadataMode: "catalog",
      type: "film",
      providerTags: [],
      userTags: [],
      origins: [],
      inMyPile: false,
      targetUrl: "https://letterboxd.com/film/arrival-2016/",
      ...fields,
    }) as Item;

  it("asks with the Source row's title and year", () => {
    expect(
      neededCatalogQuery(
        item({ catalogQuery: { title: "Arrival", year: 2016 } }),
      ),
    ).toEqual({ title: "Arrival", year: 2016 });
  });

  it("asks with the id of an IMDb Target URL", () => {
    expect(
      neededCatalogQuery(
        item({ targetUrl: "https://www.imdb.com/title/tt2543164/" }),
      ),
    ).toEqual({ imdbId: "tt2543164" });
  });

  it("asks with the slug or the short link's code of a Letterboxd Target URL", () => {
    expect(neededCatalogQuery(item({}))).toEqual({
      letterboxdSlug: "arrival-2016",
    });
    expect(
      neededCatalogQuery(item({ targetUrl: "https://boxd.it/2bg8" })),
    ).toEqual({ boxdCode: "2bg8" });
  });

  it("prefers the row's title and year to an IMDb id", () => {
    expect(
      neededCatalogQuery(
        item({
          targetUrl: "https://www.imdb.com/title/tt2543164/",
          catalogQuery: { title: "Arrival", year: 2016 },
        }),
      ),
    ).toEqual({ title: "Arrival", year: 2016 });
  });

  it("asks nothing for an Item with an entry, with nothing to ask with, or not a film", () => {
    const query = { title: "Arrival", year: 2016 };
    expect(
      neededCatalogQuery(
        item({
          catalogQuery: query,
          catalogEntry: { catalog: "tmdb", id: "329865", url: "https://x" },
        }),
      ),
    ).toBeUndefined();
    expect(
      neededCatalogQuery(item({ targetUrl: "https://example.com/arrival" })),
    ).toBeUndefined();
    expect(
      neededCatalogQuery(item({ type: "game", catalogQuery: query })),
    ).toBeUndefined();
    expect(
      neededCatalogQuery(item({ type: undefined, catalogQuery: query })),
    ).toBeUndefined();
    expect(
      neededCatalogQuery(item({ targetUrl: undefined, text: "Arrival" })),
    ).toBeUndefined();
  });

  it("asks a game with the GOG product id its catalogQuery holds, and a film never with one", () => {
    const gog = {
      type: "game",
      targetUrl: "https://www.gog.com/en/game/limbo",
      catalogQuery: { gogProductId: "1724299977" },
    };
    expect(neededCatalogQuery(item(gog))).toEqual({
      gogProductId: "1724299977",
    });
    expect(
      neededCatalogQuery(item({ ...gog, catalogQuery: { gogProductId: "0" } })),
    ).toBeUndefined();
    expect(neededCatalogQuery(item({ ...gog, type: "film" }))).toBeUndefined();
    // A Steam Target URL wins: its appid is the Item's own.
    expect(
      neededCatalogQuery(
        item({
          ...gog,
          targetUrl: "https://store.steampowered.com/app/620/Portal_2/",
        }),
      ),
    ).toEqual({ steamAppId: "620" });
  });

  it("asks a game with the appid of its Steam Target URL, from a Source or added by hand", () => {
    const game = { type: "game", metadataMode: "target" };
    expect(
      neededCatalogQuery(
        item({
          ...game,
          targetUrl: "https://store.steampowered.com/app/620/Portal_2/",
        }),
      ),
    ).toEqual({ steamAppId: "620" });
    expect(
      neededCatalogQuery(
        item({ ...game, targetUrl: "https://www.gog.com/en/game/limbo" }),
      ),
    ).toBeUndefined();
    expect(
      neededCatalogQuery(
        item({
          ...game,
          targetUrl: "https://store.steampowered.com/app/620",
          catalogEntry: { catalog: "igdb", id: "72", url: "https://x" },
        }),
      ),
    ).toBeUndefined();
    // A Steam page whose Type isn't game, or that has none, asks nothing.
    expect(
      neededCatalogQuery(
        item({
          type: "product",
          targetUrl: "https://store.steampowered.com/app/620",
        }),
      ),
    ).toBeUndefined();
  });

  it("asks in target mode too: the entry is the Item's, whichever preview it shows", () => {
    expect(
      neededCatalogQuery(
        item({
          metadataMode: "target",
          catalogQuery: { title: "Arrival", year: 2016 },
        }),
      ),
    ).toEqual({ title: "Arrival", year: 2016 });
  });
});
