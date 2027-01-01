import { describe, expect, it } from "vitest";
import { cardTitle, hostAndPath } from "../model/item.ts";
import type { Card, Item } from "../model/types.ts";
import { textMatcher } from "./text.ts";

const matchesText = (c: Card, i: Item, query: string) =>
  textMatcher(query)(c, i);

const base = {
  id: "i",
  createdAt: 0,
  updatedAt: 0,
  metadataMode: "target",
  providerTags: [],
  userTags: [],
  origins: [],
  ownPileId: "my-pile",
} as const;
const card: Card = {
  id: "c",
  createdAt: 0,
  updatedAt: 0,
  listId: "l",
  itemId: "i",
};
const text: Item = { ...base, text: "Hollow Knight" };
const url: Item = {
  ...base,
  targetUrl: "https://example.com/games/hades/?ref=x#top",
};

describe("hostAndPath", () => {
  it("drops the scheme, query, fragment, user info and trailing slash", () => {
    expect(hostAndPath(url.targetUrl!)).toBe("example.com/games/hades");
    expect(hostAndPath("HTTP://me:pw@example.com/")).toBe("example.com");
    expect(hostAndPath("https://example.com/@ana")).toBe("example.com/@ana");
    expect(hostAndPath("https://")).toBe("https://");
  });
});

describe("cardTitle", () => {
  it("prefers the override, then the manual preview, then the preview", () => {
    const preview = { title: "Fetched", site: "Example", fetchedAt: 0 };
    expect(cardTitle(card, url)).toBe("example.com/games/hades");
    expect(cardTitle(card, { ...url, preview })).toBe("Fetched");
    expect(
      cardTitle(card, { ...url, preview, manualPreview: { title: "Typed" } }),
    ).toBe("Typed");
    expect(cardTitle({ ...card, titleOverride: "Mine" }, url)).toBe("Mine");
    expect(
      cardTitle(card, { ...url, preview, manualPreview: { title: " " } }),
    ).toBe("Fetched");
  });
});

describe("textMatcher", () => {
  it("matches the Item's title and text, the title override and the note", () => {
    expect(matchesText(card, text, "knight")).toBe(true);
    expect(matchesText(card, url, "HADES")).toBe(true);
    const noted = { ...card, titleOverride: "Silksong", note: "Buy on sale" };
    expect(matchesText(noted, text, "silk")).toBe(true);
    expect(matchesText(noted, text, "SALE")).toBe(true);
    expect(matchesText(noted, text, "hollow")).toBe(true);
    expect(matchesText(noted, text, "celeste")).toBe(false);
  });

  it("matches everything with a blank query", () => {
    expect(matchesText(card, text, "  ")).toBe(true);
  });
});
