import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH } from "../ops/helpers.ts";
import { MAX_TITLE_LENGTH, previewOfPage } from "../page/page.ts";
import {
  checkRequest,
  ENTRY_POINT_VERSION,
  MAX_PAGE_NOTE_LENGTH,
  MAX_PAGE_TAG_LENGTH,
  MAX_PAGE_TAGS,
  MAX_PAGE_URL_LENGTH,
  MAX_PAGES_PER_MESSAGE,
  MAX_SENT_ID_LENGTH,
  type HandedPage,
} from "./pages.ts";

const request = (question: unknown, fields: object = {}) => ({
  sortpile: "request",
  version: ENTRY_POINT_VERSION,
  id: "q1",
  question,
  ...fields,
});

const lamp: HandedPage = {
  id: "page-1",
  targetUrl: "https://shop.example/lamp",
  pile: "my-pile",
};

const full: HandedPage = {
  ...lamp,
  preview: {
    title: "Lamp",
    site: "Shop",
    imageUrl: "https://shop.example/lamp.png",
    rating: 80,
    releaseDate: "2026",
    description: "A lamp.",
    price: {
      amount: 1000,
      currency: "EUR",
      originalAmount: 1200,
      fetchedAt: 5,
    },
    fetchedAt: 5,
  },
  pageType: "Product",
  destination: { listId: "list" },
  type: "product",
  manualPreview: { title: "My lamp" },
  manualPrice: { amount: 900, currency: "EUR" },
  userTags: ["home"],
  note: "For the desk",
};

/** What the check makes of one page: the operation, or undefined when it is refused. */
function pageOf(page: unknown) {
  const checked = checkRequest(request({ kind: "addPages", pages: [page] }));
  if (
    checked === undefined ||
    "refused" in checked ||
    checked.question.kind !== "addPages"
  )
    throw new Error("The message itself was refused.");
  return checked.question.pages[0];
}

describe("checkRequest", () => {
  it("ignores what isn't a request, and one that can't be answered", () => {
    for (const message of [
      undefined,
      null,
      "request",
      [],
      { sortpile: "answer", id: "q1" },
      request({ kind: "hello" }, { id: 1 }),
      request({ kind: "hello" }, { id: "" }),
      request({ kind: "hello" }, { id: "x".repeat(MAX_SENT_ID_LENGTH + 1) }),
    ])
      expect(checkRequest(message)).toBeUndefined();
  });

  it("refuses a version it doesn't know, whatever is asked", () => {
    for (const version of [ENTRY_POINT_VERSION + 1, "1", undefined])
      expect(checkRequest(request({ kind: "new" }, { version }))).toEqual({
        id: "q1",
        refused: "version",
      });
  });

  it("refuses a question it can't read", () => {
    for (const question of [
      undefined,
      { kind: "settings" },
      { kind: "placed" },
      { kind: "placed", targetUrl: "javascript:alert(1)" },
      { kind: "addPages", pages: lamp },
      { kind: "addPages", pages: [], waited: "yes" },
      { kind: "addPages", pages: Array(MAX_PAGES_PER_MESSAGE + 1).fill(lamp) },
      { kind: "moveCard", cardId: "card" },
      { kind: "moveCard", cardId: "card", destination: {} },
      { kind: "moveCard", cardId: "__proto__", destination: { listId: "a" } },
      {
        kind: "moveCard",
        cardId: "card",
        destination: { boardId: "board", newListTitle: " " },
      },
      {
        kind: "moveCard",
        cardId: "card",
        destination: {
          boardId: "board",
          newListTitle: "x".repeat(MAX_NAME_LENGTH + 1),
        },
      },
    ])
      expect(checkRequest(request(question))).toEqual({
        id: "q1",
        refused: "invalid",
      });
  });

  it("reads each question, without the fields it doesn't know", () => {
    const read = (question: object) => checkRequest(request(question));
    expect(read({ kind: "hello", extra: 1 })).toEqual({
      id: "q1",
      question: { kind: "hello" },
    });
    expect(read({ kind: "boards" })).toMatchObject({
      question: { kind: "boards" },
    });
    expect(read({ kind: "placed", targetUrl: lamp.targetUrl })).toMatchObject({
      question: { targetUrl: lamp.targetUrl },
    });
    expect(
      read({
        kind: "moveCard",
        cardId: "card",
        destination: { boardId: "board", newListTitle: "New", extra: 1 },
      }),
    ).toEqual({
      id: "q1",
      question: {
        kind: "moveCard",
        cardId: "card",
        destination: { boardId: "board", newListTitle: "New" },
      },
    });
  });
});

describe("a page handed over", () => {
  it("becomes an operation with everything it gave", () => {
    const { pile, ...rest } = full;
    expect(pageOf(full)).toEqual({ kind: "addPage", ...rest, pileId: pile });
  });

  it("leaves out fields that are undefined or unknown, which would override an Item's", () => {
    const op = pageOf({
      ...lamp,
      note: undefined,
      ownPileId: "articles",
      preview: { ...full.preview, imageUrl: undefined, country: "RO" },
      manualPreview: { title: "", imageUrl: undefined },
    })!;
    expect(op).not.toHaveProperty("note");
    expect(op).not.toHaveProperty("ownPileId");
    expect(op).not.toHaveProperty("pile");
    expect(op.preview).not.toHaveProperty("imageUrl");
    expect(op.preview).not.toHaveProperty("country");
    expect(op.manualPreview).toStrictEqual({ title: "" });
  });

  it("is refused alone when a field is wrong", () => {
    const { preview } = full;
    const wrong: Record<string, unknown>[] = [
      { id: "" },
      { id: "a b" },
      { id: "constructor" },
      { targetUrl: "file:///etc/passwd" },
      { targetUrl: "https://" },
      { targetUrl: `https://a.example/${"x".repeat(MAX_PAGE_URL_LENGTH)}` },
      { pile: undefined },
      { pageType: 1 },
      { type: "music" },
      { note: "x".repeat(MAX_PAGE_NOTE_LENGTH + 1) },
      { userTags: "home" },
      { userTags: [1] },
      { userTags: Array(2) },
      { userTags: ["x".repeat(MAX_PAGE_TAG_LENGTH + 1)] },
      { userTags: Array(MAX_PAGE_TAGS + 1).fill("a") },
      { destination: null },
      { destination: { listId: 1 } },
      { preview: { ...preview, title: undefined } },
      { preview: { ...preview, imageUrl: "data:image/png;base64,AA" } },
      { preview: { ...preview, rating: 101 } },
      { preview: { ...preview, fetchedAt: 0 } },
      { preview: { ...preview, price: { amount: 1.5, currency: "EUR" } } },
      { manualPreview: { title: "x".repeat(MAX_TITLE_LENGTH + 1) } },
      { manualPrice: { amount: -1, currency: "EUR" } },
      { manualPrice: { amount: 1, currency: "ZZZ" } },
    ];
    for (const fields of wrong)
      expect(pageOf({ ...full, ...fields }), JSON.stringify(fields)).toBe(
        undefined,
      );
    expect(
      checkRequest(
        request({ kind: "addPages", pages: [{ id: 1 }, lamp], waited: true }),
      ),
    ).toMatchObject({
      question: { pages: [undefined, { id: "page-1" }], waited: true },
    });
  });

  it("is taken with whatever preview the page's own reading gives", () => {
    const targetUrl = `https://${"long-name.".repeat(12)}example/lamp`;
    const offer = { price: "99999999999999999", priceCurrency: "EUR" };
    const preview = previewOfPage(
      {
        meta: new Map([["og:title", "Lamp"]]),
        jsonLd: [{ "@type": "Product", name: "Lamp", offers: offer }],
      } as never,
      new URL(targetUrl),
      5,
    );
    expect(preview).not.toHaveProperty("price");
    expect(pageOf({ ...lamp, targetUrl, preview })).toBeDefined();
  });
});
