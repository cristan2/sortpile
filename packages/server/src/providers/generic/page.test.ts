import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BLOCKED_MESSAGE,
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_PAGE_TYPE_LENGTH,
  MAX_TITLE_LENGTH,
  previewOf,
  readPage,
  skuOf,
} from "./page.ts";

function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
}

function parses(json: string): boolean {
  try {
    JSON.parse(json);
    return true;
  } catch {
    return false;
  }
}

const NOW = 1_700_000_000_000;

function preview(
  html: string,
  url = "https://www.example.com/books/long-walk",
) {
  return previewOf(readPage(html), new URL(url), NOW);
}

describe("readPage and previewOf", () => {
  it("prefers Open Graph, decodes entities, collapses whitespace and makes the image absolute", () => {
    expect(preview(fixture("open-graph.html"))).toEqual({
      title: "The Long Walk & Other Stories",
      site: "Example Shop",
      imageUrl: "https://www.example.com/images/cover.jpg?size=large",
      description: "A collection of stories — seven in all.",
      fetchedAt: NOW,
    });
  });

  it("leaves out an image URL or a type too long to keep, so no page fills the cache", () => {
    const long = `https://cdn.example.org/${"x".repeat(MAX_IMAGE_URL_LENGTH)}`;
    const type = "T".repeat(MAX_PAGE_TYPE_LENGTH);
    const page = (image: string, type: string) =>
      preview(
        `<title>t</title><meta property="og:image" content="${image}">` +
          `<meta name="twitter:image" content="/short.png">` +
          `<script type="application/ld+json">{"@type":["${type}","Book"]}</script>`,
      );
    expect(page(long, `${type}T`)).toEqual({
      title: "t",
      site: "example.com",
      imageUrl: "https://www.example.com/short.png",
      fetchedAt: NOW,
    });
    expect(page("/ok.png", type)).toMatchObject({
      imageUrl: "https://www.example.com/ok.png",
      pageType: type,
    });
  });

  it("ignores tags inside scripts", () => {
    expect(readPage(fixture("open-graph.html")).meta.get("og:title")).toContain(
      "Long",
    );
  });

  it("falls back to <title>, outside any <svg>, and to the host without www.", () => {
    expect(
      preview(fixture("title-only.html"), "http://www.blog.example.net/post"),
    ).toEqual({
      title: "Café Notes",
      site: "blog.example.net",
      imageUrl: "https://cdn.example.org/pic.png",
      fetchedAt: NOW,
    });
  });

  it("reads a page cut off in the middle of its <title>", () => {
    expect(preview(fixture("cut-off.html"))).toEqual({
      title: "Cut short",
      site: "Cut Site",
      fetchedAt: NOW,
    });
  });

  it("fails a page with no title", () => {
    expect(() => preview(fixture("no-title.html"))).toThrow(
      "The page has no title",
    );
  });

  it("drops an image that isn't an http or https URL", () => {
    const facts = readPage(fixture("no-title.html"));
    expect(facts.meta.get("og:image")).toBe("javascript:alert(1)");
    const html =
      '<title>t</title><meta property="og:image" content="javascript:alert(1)">';
    expect(preview(html).imageUrl).toBeUndefined();
  });

  it("cuts a long title and description", () => {
    const long = "word ".repeat(1000);
    const result = preview(
      `<meta property="og:title" content="${long}"><meta property="og:description" content="${long}">`,
    );
    expect(result.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
    expect(result.description?.length).toBeLessThanOrEqual(
      MAX_DESCRIPTION_LENGTH,
    );
    expect(result.title.endsWith(" ")).toBe(false);
  });

  it("keeps the first of repeated tags", () => {
    expect(
      preview(
        '<meta property="og:title" content="first"><meta property="og:title" content="second">',
      ).title,
    ).toBe("first");
  });

  describe("JSON-LD, fallbacks and Prices", () => {
    const ld = (json: unknown, head = "") =>
      `<head>${head}<script type="application/ld+json">${JSON.stringify(json)}</script></head>`;

    it("reads the main entity of a GOG page, with its Price and original", () => {
      const result = preview(
        fixture("gog-product.html"),
        "https://www.gog.com/en/game/cyberpunk_2077",
      );
      expect(result.price).toEqual({
        amount: 7155,
        currency: "RON",
        originalAmount: 23845,
        fetchedAt: NOW,
      });
      expect(result.pageType).toBe("Product");
      expect(result.title).not.toBe("");
    });

    it("reads a GOG page's product id from its sku, and only a sku of digits", () => {
      expect(skuOf(readPage(fixture("gog-product.html")))).toBe("2093619782");
      expect(
        skuOf(readPage(ld({ "@type": "Product", name: "P", sku: 42 }))),
      ).toBe("42");
      expect(
        skuOf(readPage(ld({ "@type": "Product", name: "P", sku: "AB-1" }))),
      ).toBeUndefined();
      expect(skuOf(readPage("<title>T</title>"))).toBeUndefined();
    });

    it("reads an eMAG page whose JSON-LD has a raw control character, with no original", () => {
      const html = fixture("emag-product.html");
      const result = preview(html, "https://www.emag.ro/x/pd/1/");
      expect(result.price).toEqual({
        amount: 2135,
        currency: "RON",
        fetchedAt: NOW,
      });
      expect(result.price).not.toHaveProperty("originalAmount");
    });

    it("reads a block with a raw control character inside a string", () => {
      const block = `{"@type":"Product","name":"Line\u0001one\ttwo","offers":{"price":"9.5","priceCurrency":"RON"}}`;
      expect(parses(block)).toBe(false);
      const result = preview(
        `<script type="application/ld+json">${block}</script>`,
      );
      expect(result.title).toBe("Line one two");
      expect(result.price?.amount).toBe(950);
    });

    it("gives a Humble page no Price and no page type", () => {
      const result = preview(
        fixture("humble-no-price.html"),
        "https://www.humblebundle.com/store/hades",
      );
      expect(result.price).toBeUndefined();
      expect(result.pageType).toBeUndefined();
      expect(result.title).not.toBe("");
    });

    it("finds the entity in an array, in a @graph, and skips other types", () => {
      const entity = { "@type": ["VideoGame", "Product"], name: "Hades" };
      for (const json of [
        [{ "@type": "BreadcrumbList" }, entity],
        {
          "@context": "https://schema.org",
          "@graph": [{ "@type": "Organization", name: "Shop" }, entity],
        },
      ]) {
        const result = preview(ld(json) + "<title>Other</title>");
        expect(result.title).toBe("Hades");
        expect(result.pageType).toBe("VideoGame");
      }
      expect(
        preview(
          "<title>Other</title>" +
            ld({ "@type": "Organization", name: "Shop" }),
        ).title,
      ).toBe("Other");
    });

    it("skips a block that does not parse and reads the next", () => {
      const html =
        '<title>T</title><script type="application/ld+json">{nope</script>' +
        ld({
          "@type": "Book",
          name: "Dune",
          image: { url: "/d.png" },
          datePublished: "1965",
          aggregateRating: { ratingValue: "4", bestRating: 5 },
        });
      expect(preview(html)).toMatchObject({
        title: "Dune",
        imageUrl: "https://www.example.com/d.png",
        releaseDate: "1965",
        rating: 80,
      });
    });

    it("takes each field from the first source that has it", () => {
      const head =
        '<meta name="twitter:title" content="Tw"><meta name="twitter:image" content="/tw.png">' +
        '<meta name="twitter:description" content="Twd"><meta name="description" content="Meta">' +
        '<link rel="image_src" href="/src.png"><title>Doc</title>';
      expect(preview(`<head>${head}</head>`)).toMatchObject({
        title: "Tw",
        imageUrl: "https://www.example.com/tw.png",
        description: "Twd",
      });
      const noTwitter = head.replace(/<meta name="twitter[^>]*>/g, "");
      expect(preview(`<head>${noTwitter}</head>`)).toMatchObject({
        title: "Doc",
        imageUrl: "https://www.example.com/src.png",
        description: "Meta",
      });
      expect(
        preview(
          `<head><meta property="og:title" content="Og"><meta property="og:image" content="/og.png">${head}</head>`,
        ),
      ).toMatchObject({
        title: "Og",
        imageUrl: "https://www.example.com/og.png",
      });
      expect(
        preview(
          ld(
            {
              "@type": "Movie",
              name: "Film",
              description: "D",
              image: "/f.png",
            },
            head,
          ),
        ),
      ).toMatchObject({
        title: "Film",
        description: "D",
        imageUrl: "https://www.example.com/f.png",
      });
    });

    it("does not guess an image from <img>", () => {
      expect(
        preview('<title>T</title><img src="/a.png">').imageUrl,
      ).toBeUndefined();
    });

    it.each([
      [{ "@type": "Offer", price: "39,99", priceCurrency: "EUR" }, 3999],
      [
        [
          { "@type": "Offer", price: 12.5, priceCurrency: "usd" },
          { price: 1, priceCurrency: "USD" },
        ],
        1250,
      ],
      [
        {
          "@type": "AggregateOffer",
          lowPrice: "1.234,56",
          priceCurrency: "RON",
        },
        123456,
      ],
      [{ price: 500, priceCurrency: "JPY" }, 500],
    ])("reads the Price of offers %j", (offers, amount) => {
      const result = preview(ld({ "@type": "Product", name: "P", offers }));
      expect(result.price?.amount).toBe(amount);
    });

    it.each([
      { price: "free", priceCurrency: "EUR" },
      { price: "10" },
      { price: "10", priceCurrency: "euro" },
    ])("leaves out the Price of offer %j", (offers) => {
      const result = preview(ld({ "@type": "Product", name: "P", offers }));
      expect(result.price).toBeUndefined();
    });

    it("tells a bot check with nothing in it from a page with no title", () => {
      expect(() =>
        preview("<html><body>Verifying you are human</body></html>"),
      ).toThrow(BLOCKED_MESSAGE);
      expect(() => preview(fixture("no-title.html"))).toThrow(
        "The page has no title",
      );
    });
  });
});
