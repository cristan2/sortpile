import { skuOfPage } from "@sortpile/core";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BLOCKED_MESSAGE, previewOf, readPage } from "./page.ts";

function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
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

  it("keeps the first of repeated tags", () => {
    expect(
      preview(
        '<meta property="og:title" content="first"><meta property="og:title" content="second">',
      ).title,
    ).toBe("first");
  });

  it("reads tags by name or property, the image_src link and each JSON-LD block unparsed", () => {
    const facts = readPage(
      '<meta name="Twitter:Title" content="Tw"><meta property="og:title" content="Og">' +
        '<link rel="image_src" href="/src.png"><title>Doc</title>' +
        '<script type="application/ld+json">{nope</script>' +
        '<script type="application/ld+json">{"@type":"Book"}</script>',
    );
    expect(facts).toEqual({
      meta: new Map([
        ["twitter:title", "Tw"],
        ["og:title", "Og"],
      ]),
      title: "Doc",
      imageSrc: "/src.png",
      jsonLd: ["{nope", '{"@type":"Book"}'],
    });
  });

  describe("JSON-LD and pages with nothing to read", () => {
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

    it("reads a GOG page's product id from its sku", () => {
      expect(skuOfPage(readPage(fixture("gog-product.html")))).toBe(
        "2093619782",
      );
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

    it("gives a Humble page no Price and no page type", () => {
      const result = preview(
        fixture("humble-no-price.html"),
        "https://www.humblebundle.com/store/hades",
      );
      expect(result.price).toBeUndefined();
      expect(result.pageType).toBeUndefined();
      expect(result.title).not.toBe("");
    });

    it("does not guess an image from <img>", () => {
      expect(
        preview('<title>T</title><img src="/a.png">').imageUrl,
      ).toBeUndefined();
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
