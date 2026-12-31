import { describe, expect, it } from "vitest";
import { isHttpProtocol, siteOfHost } from "./http.ts";
import {
  isGenericKey,
  gogPackGameUrl,
  isGogProductKey,
  isGogSlugKey,
  normalizeUrl,
  urlOfGenericKey,
  urlOfGogSlugKey,
  withoutTracking,
} from "./normalize.ts";

describe("normalizeUrl", () => {
  it.each([
    ["https://store.steampowered.com/app/620/Portal_2/", "steam:app:620"],
    ["https://store.steampowered.com/app/620", "steam:app:620"],
    ["http://store.steampowered.com/app/620/", "steam:app:620"],
    [
      "https://store.steampowered.com/app/620/Portal_2/?snr=1_7_15__13&curator_clanid=1",
      "steam:app:620",
    ],
    ["https://STORE.steampowered.com/app/620/#reviews", "steam:app:620"],
    ["https://www.store.steampowered.com/app/620", "steam:app:620"],
  ])("gives a Steam app %s the key %s", (url, key) => {
    expect(normalizeUrl(url)).toBe(key);
  });

  it.each([
    ["https://www.gog.com/en/game/the_witcher_3", "gog:slug:the_witcher_3"],
    ["https://www.gog.com/pt-br/game/the_witcher_3/", "gog:slug:the_witcher_3"],
    [
      "https://gog.com/game/The_Witcher_3?utm_source=x",
      "gog:slug:the_witcher_3",
    ],
  ])("gives a GOG game %s the key %s", (url, key) => {
    expect(normalizeUrl(url)).toBe(key);
  });

  it.each([
    ["https://boxd.it/2bg8", "letterboxd:2bg8"],
    ["https://letterboxd.com/film/the-matrix/", "letterboxd:the-matrix"],
    [
      "https://letterboxd.com/cristan/film/the-post-2017/",
      "letterboxd:the-post-2017",
    ],
    [
      "https://letterboxd.com/cristan/film/the-post-2017/1/",
      "letterboxd:the-post-2017",
    ],
    [
      "https://letterboxd.com/film/the-matrix/reviews/",
      "letterboxd:the-matrix",
    ],
    ["https://www.themoviedb.org/movie/603-the-matrix", "tmdb:movie:603"],
    ["https://www.themoviedb.org/movie/603?language=en", "tmdb:movie:603"],
    ["https://www.igdb.com/games/portal-2", "igdb:game:portal-2"],
    ["https://igdb.com/games/Hades--1/?x=1#media", "igdb:game:hades--1"],
    [
      "https://openlibrary.org/works/OL893414W/Dune?edition=key%3A/books/OL1M",
      "openlibrary:work:OL893414W",
    ],
    [
      "https://openlibrary.org/books/ol17952222m/Dune",
      "openlibrary:edition:OL17952222M",
    ],
    [
      "https://openlibrary.org/isbn/0441013597",
      "openlibrary:isbn:9780441013593",
    ],
    [
      "https://openlibrary.org/isbn/978-0-441-01359-3",
      "openlibrary:isbn:9780441013593",
    ],
    ["https://www.goodreads.com/book/show/104.Dune", "goodreads:book:104"],
    ["https://www.goodreads.com/book/show/104-dune?x=1", "goodreads:book:104"],
    ["https://goodreads.com/en/book/show/104/", "goodreads:book:104"],
  ])("gives %s the key %s", (url, key) => {
    expect(normalizeUrl(url)).toBe(key);
  });

  it.each([
    // Shapes a known service doesn't claim fall through to the generic key.
    [
      "https://store.steampowered.com/app/abc",
      "url:store.steampowered.com/app/abc",
    ],
    ["https://store.steampowered.com/", "url:store.steampowered.com"],
    ["https://www.gog.com/en/games", "url:gog.com/en/games"],
    [
      "https://letterboxd.com/ana/watchlist/",
      "url:letterboxd.com/ana/watchlist",
    ],
    // A member's pages other than a review of one film.
    ["https://letterboxd.com/ana/films/", "url:letterboxd.com/ana/films"],
    [
      "https://letterboxd.com/ana/film/heat/reviews/",
      "url:letterboxd.com/ana/film/heat/reviews",
    ],
    [
      "https://letterboxd.com/ana/film/heat/1/likes/",
      "url:letterboxd.com/ana/film/heat/1/likes",
    ],
    [
      "https://letterboxd.com/ana/list/heists/",
      "url:letterboxd.com/ana/list/heists",
    ],
    [
      "https://www.themoviedb.org/movie/the-matrix",
      "url:themoviedb.org/movie/the-matrix",
    ],
    ["https://www.igdb.com/games", "url:igdb.com/games"],
    [
      "https://www.igdb.com/games/portal-2/reviews",
      "url:igdb.com/games/portal-2/reviews",
    ],
    ["https://www.igdb.com/games/port%20al", "url:igdb.com/games/port%20al"],
    [
      "https://openlibrary.org/authors/OL79034A",
      "url:openlibrary.org/authors/OL79034A",
    ],
    // A wrong check digit.
    [
      "https://openlibrary.org/isbn/0441013598",
      "url:openlibrary.org/isbn/0441013598",
    ],
    [
      "https://www.goodreads.com/book/show/104abc",
      "url:goodreads.com/book/show/104abc",
    ],
    [
      "https://www.goodreads.com/author/show/58.Frank_Herbert",
      "url:goodreads.com/author/show/58.Frank_Herbert",
    ],
  ])("gives %s the generic key %s", (url, key) => {
    expect(normalizeUrl(url)).toBe(key);
  });

  describe("other URLs", () => {
    it.each([
      ["https://Example.COM/Path", "url:example.com/Path"],
      ["https://www.example.com/a", "url:example.com/a"],
      ["https://example.com/a/", "url:example.com/a"],
      ["https://example.com/a//", "url:example.com/a"],
      ["https://example.com/", "url:example.com"],
      ["https://example.com", "url:example.com"],
      ["http://example.com/a", "url:example.com/a"],
      ["https://example.com./a", "url:example.com/a"],
      ["https://example.com:443/a", "url:example.com/a"],
      ["https://example.com:8443/a", "url:example.com:8443/a"],
      ["https://example.com/a#section", "url:example.com/a"],
      ["https://ana:secret@example.com/a", "url:example.com/a"],
      ["  https://example.com/a  ", "url:example.com/a"],
    ])("normalizes %s to %s", (url, key) => {
      expect(normalizeUrl(url)).toBe(key);
    });

    it.each([
      ["https://example.com/a?utm_source=x&utm_medium=y", "url:example.com/a"],
      ["https://example.com/a?id=3&utm_campaign=z", "url:example.com/a?id=3"],
      ["https://example.com/a?ref=hn&id=3", "url:example.com/a?id=3"],
      ["https://example.com/a?fbclid=abc", "url:example.com/a"],
      ["https://example.com/a?gclid=abc&b=2&a=1", "url:example.com/a?b=2&a=1"],
      ["https://example.com/a?UTM_Source=x", "url:example.com/a"],
      ["https://example.com/a?utm%5Fsource=x", "url:example.com/a"],
      ["https://example.com/a?referrer=x", "url:example.com/a?referrer=x"],
      ["https://example.com/a?", "url:example.com/a"],
      ["https://example.com/a?&&id=3&", "url:example.com/a?id=3"],
      ["https://example.com/a?%E0%A4%A=1", "url:example.com/a?%E0%A4%A=1"],
    ])("drops tracking parameters: %s is %s", (url, key) => {
      expect(normalizeUrl(url)).toBe(key);
    });

    it("keeps the order of the parameters it keeps", () => {
      expect(normalizeUrl("https://example.com/?b=1&a=2")).not.toBe(
        normalizeUrl("https://example.com/?a=2&b=1"),
      );
    });
  });

  it("never gives a generic URL a service's key", () => {
    // A single-label host with a port would otherwise read as `letterboxd:<code>`.
    expect(normalizeUrl("http://letterboxd:2000/")).toBe("url:letterboxd:2000");
  });

  it.each([
    "",
    "not a url",
    "example.com/a",
    "ftp://example.com/a",
    "file:///C:/secret.txt",
    "javascript:alert(1)",
    "data:text/html,hi",
    "mailto:ana@example.com",
  ])("refuses %j", (url) => {
    expect(normalizeUrl(url)).toBeUndefined();
  });
});

describe("isGenericKey", () => {
  it("tells generic keys from service keys", () => {
    expect(isGenericKey("url:example.com")).toBe(true);
    expect(isGenericKey("steam:app:620")).toBe(false);
    expect(isGenericKey("letterboxd:2bg8")).toBe(false);
  });
});

describe("urlOfGenericKey", () => {
  it("rebuilds the page a generic key stands for, at https unless asked", () => {
    const key = normalizeUrl(
      "http://www.Example.com:8443/a/?utm_source=x&id=3#top",
    );
    expect(key).toBe("url:example.com:8443/a?id=3");
    expect(urlOfGenericKey(key ?? "")).toBe("https://example.com:8443/a?id=3");
    expect(urlOfGenericKey("url:example.com", "http:")).toBe(
      "http://example.com",
    );
  });

  it("gives nothing for a service key", () => {
    expect(urlOfGenericKey("steam:app:620")).toBeUndefined();
  });
});

describe("isHttpProtocol and siteOfHost", () => {
  it("allows only http and https", () => {
    expect(isHttpProtocol("http:")).toBe(true);
    expect(isHttpProtocol("https:")).toBe(true);
    expect(isHttpProtocol("ftp:")).toBe(false);
    expect(isHttpProtocol("javascript:")).toBe(false);
  });

  it("names a site after its host without www.", () => {
    expect(siteOfHost("www.Example.com.")).toBe("example.com");
    expect(siteOfHost("blog.example.com")).toBe("blog.example.com");
    expect(siteOfHost("wwwexample.com")).toBe("wwwexample.com");
  });
});

describe("urlOfGogSlugKey", () => {
  it("gives the English game page, whatever form of GOG URL made the key", () => {
    for (const url of [
      "https://www.gog.com/game/cyberpunk_2077",
      "https://www.gog.com/en/game/cyberpunk_2077",
      "https://www.gog.com/pt-br/game/Cyberpunk_2077/?utm_source=x",
    ]) {
      const key = normalizeUrl(url) ?? "";
      expect(key).toBe("gog:slug:cyberpunk_2077");
      expect(urlOfGogSlugKey(key)).toBe(
        "https://www.gog.com/en/game/cyberpunk_2077",
      );
    }
  });

  it("keys a pack's game by the product id in its fragment, and the pack's page by its slug", () => {
    const url = gogPackGameUrl("quest_for_glory", "1207661323");
    expect(url).toBe(
      "https://www.gog.com/en/game/quest_for_glory#product=1207661323",
    );
    expect(normalizeUrl(url)).toBe("gog:product:1207661323");
    expect(isGogProductKey("gog:product:1207661323")).toBe(true);
    expect(isGogProductKey("gog:product:")).toBe(false);
    expect(isGogProductKey("gog:slug:quest_for_glory")).toBe(false);
    expect(normalizeUrl("https://www.gog.com/en/game/quest_for_glory")).toBe(
      "gog:slug:quest_for_glory",
    );
    // Any other fragment is dropped, as for every URL.
    expect(
      normalizeUrl("https://www.gog.com/en/game/quest_for_glory#reviews"),
    ).toBe("gog:slug:quest_for_glory");
  });

  it("gives nothing for a product key or any other key", () => {
    expect(urlOfGogSlugKey("gog:product:1495134320")).toBeUndefined();
    expect(urlOfGogSlugKey("url:example.com")).toBeUndefined();
    expect(urlOfGogSlugKey("gog:slug:")).toBeUndefined();
    expect(isGogSlugKey("gog:product:1")).toBe(false);
    expect(isGogSlugKey("gog:slug:witcher_3")).toBe(true);
  });
});

describe("withoutTracking", () => {
  it.each([
    [
      "https://www.shop.example/Lamp/?utm_source=mail&size=2&ref=x#red",
      "https://www.shop.example/Lamp/?size=2#red",
    ],
    ["https://shop.example/lamp?fbclid=1", "https://shop.example/lamp"],
    [
      "https://shop.example/a?q=b+c&d=%2F&&e",
      "https://shop.example/a?q=b+c&d=%2F&e",
    ],
    ["http://me:secret@shop.example/", "http://shop.example/"],
  ])("writes %s as %s", (url, kept) => {
    expect(withoutTracking(url)).toBe(kept);
  });

  it("gives undefined for what isn't an http or https URL", () => {
    expect(withoutTracking("about:config")).toBeUndefined();
    expect(withoutTracking("lamp")).toBeUndefined();
  });
});
