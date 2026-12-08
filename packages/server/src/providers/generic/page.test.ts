import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  previewOf,
  readPage,
} from "./page.ts";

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
});
