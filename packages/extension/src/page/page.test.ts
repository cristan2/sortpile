import {
  checkRequest,
  ENTRY_POINT_VERSION,
  DEFAULT_PILE_ID,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { pageOf } from "./page.ts";
import type { ReadPage } from "./readDom.ts";

const READ: ReadPage = {
  url: "https://shop.example/lamp",
  meta: [["og:site_name", "Shop"]],
  title: "Lamps",
  jsonLd: [
    JSON.stringify({
      "@type": "Product",
      name: "Desk lamp",
      image: "/lamp.png",
      offers: { price: "39.99", priceCurrency: "EUR" },
    }),
  ],
  selection: "  For the desk\n",
  images: [],
};
const NOW = 1_700_000_000_000;
const URL_ = "https://me:secret@shop.example/lamp?utm_source=mail&size=2#red";

describe("pageOf", () => {
  it("makes a page that sortpile takes", () => {
    const page = pageOf("id-1", URL_, "Tab", READ, NOW);
    expect(page).toEqual({
      id: "id-1",
      targetUrl: "https://shop.example/lamp?size=2#red",
      pile: DEFAULT_PILE_ID,
      preview: {
        title: "Desk lamp",
        site: "Shop",
        imageUrl: "https://shop.example/lamp.png",
        price: { amount: 3999, currency: "EUR", fetchedAt: NOW },
        fetchedAt: NOW,
      },
      pageType: "Product",
      note: "For the desk",
    });
    const checked = checkRequest({
      sortpile: "request",
      version: ENTRY_POINT_VERSION,
      id: "1",
      question: { kind: "addPages", pages: [page] },
    });
    expect(checked).toMatchObject({
      question: { pages: [{ kind: "addPage", pageType: "Product" }] },
    });
  });

  it("saves a page that can't be read with its address and the tab's title", () => {
    expect(
      pageOf(
        "id-1",
        "https://www.shop.example/a.pdf",
        "Manual",
        undefined,
        NOW,
      ),
    ).toEqual({
      id: "id-1",
      targetUrl: "https://www.shop.example/a.pdf",
      pile: DEFAULT_PILE_ID,
      preview: { title: "Manual", site: "shop.example", fetchedAt: NOW },
    });
  });

  it("gives no page for an address that sortpile doesn't take", () => {
    for (const url of [
      "about:config",
      "file:///C:/a.html",
      `https://shop.example/${"a".repeat(2048)}`,
    ])
      expect(pageOf("id-1", url, "Tab", undefined, NOW)).toBeUndefined();
  });
});
