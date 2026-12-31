import { describe, expect, it } from "vitest";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_PAGE_TYPE_LENGTH,
  MAX_TITLE_LENGTH,
  previewOfPage,
  skuOfPage,
  type PageFacts,
} from "./page.ts";

const NOW = 1_700_000_000_000;

/** What a reader of a page would fill in, with JSON-LD given as values or as unparsed text. */
function factsOf(
  given: {
    meta?: Record<string, string>;
    title?: string;
    imageSrc?: string;
    jsonLd?: readonly unknown[];
  } = {},
): PageFacts {
  const { meta = {}, jsonLd = [], ...rest } = given;
  return {
    ...rest,
    meta: new Map(Object.entries(meta)),
    jsonLd: jsonLd.map((block) =>
      typeof block === "string" ? block : JSON.stringify(block),
    ),
  };
}

function preview(given: Parameters<typeof factsOf>[0]) {
  return previewOfPage(
    factsOf(given),
    new URL("https://www.example.com/books/long-walk"),
    NOW,
  );
}

describe("previewOfPage", () => {
  it("gives nothing for a page with no title", () => {
    expect(preview({})).toBeUndefined();
    expect(
      preview({ title: "  ", meta: { "og:image": "/a.png" } }),
    ).toBeUndefined();
  });

  it("collapses whitespace, makes the image absolute and falls back to the host without www.", () => {
    expect(
      preview({ title: " Long\n  Walk ", meta: { "og:image": "/a.png" } }),
    ).toEqual({
      title: "Long Walk",
      site: "example.com",
      imageUrl: "https://www.example.com/a.png",
      fetchedAt: NOW,
    });
  });

  it("leaves out an image URL or a type too long to keep, so no page fills the cache", () => {
    const long = `https://cdn.example.org/${"x".repeat(MAX_IMAGE_URL_LENGTH)}`;
    const type = "T".repeat(MAX_PAGE_TYPE_LENGTH);
    const page = (image: string, type: string) =>
      preview({
        title: "t",
        meta: { "og:image": image, "twitter:image": "/short.png" },
        jsonLd: [{ "@type": [type, "Book"] }],
      });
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

  it("drops an image that isn't an http or https URL", () => {
    expect(
      preview({ title: "t", meta: { "og:image": "javascript:alert(1)" } }),
    ).not.toHaveProperty("imageUrl");
  });

  it("cuts a long title and description", () => {
    const long = "word ".repeat(1000);
    const result = preview({
      meta: { "og:title": long, "og:description": long },
    });
    expect(result?.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
    expect(result?.description?.length).toBeLessThanOrEqual(
      MAX_DESCRIPTION_LENGTH,
    );
    expect(result?.title.endsWith(" ")).toBe(false);
  });

  it("reads a block with a raw control character inside a string", () => {
    const block = `{"@type":"Product","name":"Line\u0001one\ttwo","offers":{"price":"9.5","priceCurrency":"RON"}}`;
    expect(() => {
      JSON.parse(block);
    }).toThrow();
    const result = preview({ jsonLd: [block] });
    expect(result?.title).toBe("Line one two");
    expect(result?.price?.amount).toBe(950);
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
      const result = preview({ title: "Other", jsonLd: [json] });
      expect(result?.title).toBe("Hades");
      expect(result?.pageType).toBe("VideoGame");
    }
    expect(
      preview({
        title: "Other",
        jsonLd: [{ "@type": "Organization", name: "Shop" }],
      })?.title,
    ).toBe("Other");
  });

  it("skips a block that does not parse and reads the next", () => {
    const book = {
      "@type": "Book",
      name: "Dune",
      image: { url: "/d.png" },
      datePublished: "1965",
      aggregateRating: { ratingValue: "4", bestRating: 5 },
    };
    expect(preview({ title: "T", jsonLd: ["{nope", book] })).toMatchObject({
      title: "Dune",
      imageUrl: "https://www.example.com/d.png",
      releaseDate: "1965",
      rating: 80,
    });
  });

  it("takes each field from the first source that has it", () => {
    const last = {
      title: "Doc",
      imageSrc: "/src.png",
      meta: { description: "Meta" },
    };
    const twitter = {
      ...last,
      meta: {
        ...last.meta,
        "twitter:title": "Tw",
        "twitter:image": "/tw.png",
        "twitter:description": "Twd",
      },
    };
    const openGraph = {
      ...twitter,
      meta: {
        ...twitter.meta,
        "og:title": "Og",
        "og:image": "/og.png",
        "og:description": "Ogd",
      },
    };
    const film = {
      "@type": "Movie",
      name: "Film",
      description: "D",
      image: "/f.png",
    };
    expect(preview(last)).toMatchObject({
      title: "Doc",
      imageUrl: "https://www.example.com/src.png",
      description: "Meta",
    });
    expect(preview(twitter)).toMatchObject({
      title: "Tw",
      imageUrl: "https://www.example.com/tw.png",
      description: "Twd",
    });
    expect(preview(openGraph)).toMatchObject({
      title: "Og",
      imageUrl: "https://www.example.com/og.png",
      description: "Ogd",
    });
    expect(preview({ ...openGraph, jsonLd: [film] })).toMatchObject({
      title: "Film",
      imageUrl: "https://www.example.com/f.png",
      description: "D",
    });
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
    const result = preview({
      jsonLd: [{ "@type": "Product", name: "P", offers }],
    });
    expect(result?.price?.amount).toBe(amount);
  });

  it.each([
    { price: "free", priceCurrency: "EUR" },
    { price: "10" },
    { price: "10", priceCurrency: "euro" },
  ])("leaves out the Price of offer %j", (offers) => {
    const result = preview({
      jsonLd: [{ "@type": "Product", name: "P", offers }],
    });
    expect(result).toBeDefined();
    expect(result).not.toHaveProperty("price");
  });
});

describe("skuOfPage", () => {
  it("reads only a sku of digits", () => {
    const sku = (value: unknown) =>
      skuOfPage(
        factsOf({ jsonLd: [{ "@type": "Product", name: "P", sku: value }] }),
      );
    expect(sku("2093619782")).toBe("2093619782");
    expect(sku(42)).toBe("42");
    expect(sku("AB-1")).toBeUndefined();
    expect(skuOfPage(factsOf({ title: "T" }))).toBeUndefined();
  });
});
