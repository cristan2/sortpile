import { describe, expect, it } from "vitest";
import { SITE_NAMES, siteNameOfUrl } from "./sites.ts";

describe("siteNameOfUrl", () => {
  it("names the known sites of §5.2 from the table", () => {
    expect(siteNameOfUrl("https://store.steampowered.com/app/620/")).toBe(
      SITE_NAMES.steam,
    );
    expect(siteNameOfUrl("https://www.gog.com/game/portal_2")).toBe(
      SITE_NAMES.gog,
    );
    expect(siteNameOfUrl("https://letterboxd.com/film/arrival-2016/")).toBe(
      SITE_NAMES.letterboxd,
    );
    expect(siteNameOfUrl("https://themoviedb.org/movie/603-the-matrix")).toBe(
      SITE_NAMES.tmdb,
    );
    expect(siteNameOfUrl("https://www.igdb.com/games/portal-2")).toBe(
      SITE_NAMES.igdb,
    );
    for (const host of ["www.imdb.com", "m.imdb.com"])
      expect(siteNameOfUrl(`https://${host}/title/tt0113277/`)).toBe(
        SITE_NAMES.imdb,
      );
  });

  it("names a known site's other pages the same", () => {
    expect(siteNameOfUrl("https://boxd.it/aBcD")).toBe(SITE_NAMES.letterboxd);
    expect(siteNameOfUrl("https://letterboxd.com/someone/")).toBe(
      SITE_NAMES.letterboxd,
    );
  });

  it("names any other page by its host without www.", () => {
    expect(siteNameOfUrl("https://WWW.Amazon.com/dp/B0?ref=x")).toBe(
      "amazon.com",
    );
    expect(siteNameOfUrl("https://store.example.com/")).toBe(
      "store.example.com",
    );
  });

  it("is undefined for what isn't an http(s) URL", () => {
    expect(siteNameOfUrl("ftp://example.com/")).toBeUndefined();
    expect(siteNameOfUrl("not a url")).toBeUndefined();
  });
});
