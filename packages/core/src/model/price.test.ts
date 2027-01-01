import { describe, expect, it } from "vitest";
import { PRICE_MAX_AGE_MS } from "../api/previews.ts";
import {
  currencyDigits,
  discountPercent,
  formatAmount,
  formatListTotal,
  formatPrice,
  formatTotalAmount,
  listTotal,
  majorAmountText,
  parseMinorAmount,
  shownPrice,
  toMinorUnits,
} from "./price.ts";
import type { Item, Price, Source } from "./types.ts";

const now = 10 * PRICE_MAX_AGE_MS;
const fetched: Price = { amount: 3599, currency: "EUR", fetchedAt: now - 1 };
const manual: Price = { amount: 2000, currency: "RON", fetchedAt: now - 5 };

const source = (id: string, includePrices: boolean) =>
  ({ id, includePrices }) as Source;
const sources = {
  wishlist: source("wishlist", true),
  library: source("library", false),
};

function item(fields: Partial<Item>): Item {
  return {
    id: "i",
    createdAt: 0,
    updatedAt: 0,
    targetUrl: "https://example.com/",
    metadataMode: "target",
    providerTags: [],
    userTags: [],
    origins: [],
    preview: { title: "T", site: "S", price: fetched, fetchedAt: now - 1 },
    ...fields,
  } as Item;
}

const inPile = (sourceId: string) => ({
  origins: [{ sourceId, receivedIndex: 0 }],
});

describe("shownPrice", () => {
  it("shows the fetched Price when a Pile the Item is in includes prices", () => {
    expect(shownPrice(item(inPile("wishlist")), { sources }, now)).toEqual({
      price: fetched,
      manual: false,
      stale: false,
    });
    const both = item({
      origins: [
        { sourceId: "library", receivedIndex: 0 },
        { sourceId: "wishlist", receivedIndex: 3 },
      ],
    });
    expect(shownPrice(both, { sources }, now)?.price).toEqual(fetched);
  });

  it("shows a film's Price like any Item's, fetched or Manual", () => {
    const film = item({ ...inPile("wishlist"), type: "film" });
    expect(shownPrice(film, { sources }, now)?.price).toEqual(fetched);
    expect(
      shownPrice({ ...film, manualPrice: manual }, { sources }, now)?.price,
    ).toEqual(manual);
  });

  it("marks a fetched Price from another Store country stale, with its country", () => {
    const bought = { ...fetched, country: "RO" };
    const pricedItem = item({
      ...inPile("wishlist"),
      preview: { title: "T", site: "S", price: bought, fetchedAt: now },
    });
    expect(shownPrice(pricedItem, { sources }, now, "RO")?.stale).toBe(false);
    expect(shownPrice(pricedItem, { sources }, now)?.stale).toBe(false);
    expect(shownPrice(pricedItem, { sources }, now, "US")).toMatchObject({
      stale: true,
      otherCountry: "RO",
    });
  });

  it("shows nothing fetched when no Pile the Item is in includes prices", () => {
    expect(
      shownPrice(item(inPile("library")), { sources }, now),
    ).toBeUndefined();
    expect(shownPrice(item(inPile("gone")), { sources }, now)).toBeUndefined();
  });

  it("always includes prices in My pile", () => {
    expect(
      shownPrice(item({ ownPileId: "my-pile" }), { sources }, now)?.price,
    ).toEqual(fetched);
  });

  it("shows nothing for an Item with no Price", () => {
    const bare = item({ ownPileId: "my-pile" });
    expect(
      shownPrice(
        { ...bare, preview: { title: "T", site: "S", fetchedAt: 1 } },
        { sources },
        now,
      ),
    ).toBeUndefined();
  });

  it("shows the Manual price over the fetched one, which it keeps beside it", () => {
    expect(
      shownPrice(
        item({ ...inPile("wishlist"), manualPrice: manual }),
        { sources },
        now,
      ),
    ).toEqual({ price: manual, manual: true, fetched, stale: false });
  });

  it("shows a Manual price even where no Pile includes prices, without the fetched one", () => {
    expect(
      shownPrice(
        item({ ...inPile("library"), manualPrice: manual }),
        { sources },
        now,
      ),
    ).toEqual({ price: manual, manual: true, stale: false });
  });

  it("marks a fetched Price older than the price age as stale", () => {
    const old = { ...fetched, fetchedAt: now - PRICE_MAX_AGE_MS - 1 };
    const stale = item({
      ownPileId: "my-pile",
      preview: { title: "T", site: "S", price: old, fetchedAt: now },
    });
    expect(shownPrice(stale, { sources }, now)?.stale).toBe(true);
    expect(
      shownPrice({ ...stale, manualPrice: manual }, { sources }, now)?.stale,
    ).toBe(true);
    const fresh = { ...fetched, fetchedAt: now - PRICE_MAX_AGE_MS };
    expect(
      shownPrice(
        item({
          ownPileId: "my-pile",
          preview: { title: "T", site: "S", price: fresh, fetchedAt: now },
        }),
        { sources },
        now,
      )?.stale,
    ).toBe(false);
  });
});

describe("formatAmount", () => {
  // Intl separates the amount and a symbol after it with a no-break space.
  const plain = (text: string) => text.replace(/\u00a0|\u202f/g, " ");

  it("shows major units with the currency's symbol in the locale's format", () => {
    expect(plain(formatAmount(3599, "EUR", "ro-RO"))).toBe("35,99 €");
    expect(formatAmount(3599, "USD", "en-US")).toBe("$35.99");
    expect(formatAmount(3599, "GBP", "en-GB")).toBe("£35.99");
    expect(plain(formatPrice({ ...fetched, amount: 5999 }, "de-DE"))).toBe(
      "59,99 €",
    );
  });

  it("shows Free for 0", () => {
    expect(formatAmount(0, "EUR", "ro-RO")).toBe("Free");
  });

  it("follows the currency's minor units", () => {
    expect(formatAmount(500, "JPY", "en-US")).toBe("¥500");
    expect(currencyDigits("KWD")).toBe(3);
    expect(toMinorUnits(35.99, "EUR")).toBe(3599);
    expect(toMinorUnits(500, "JPY")).toBe(500);
  });

  it("shows the code of a currency Intl doesn't know", () => {
    expect(formatAmount(150, "X1", "en-US")).toBe("1.50 X1");
  });
});

describe("discountPercent", () => {
  it("is the discount in whole percent, or none", () => {
    expect(discountPercent({ ...fetched, originalAmount: 5999 })).toBe(40);
    expect(discountPercent(fetched)).toBeUndefined();
    expect(
      discountPercent({ ...fetched, originalAmount: fetched.amount }),
    ).toBeUndefined();
  });
});

describe("listTotal", () => {
  const price = (
    amount: number,
    currency: string,
    country?: string,
  ): Price => ({
    amount,
    currency,
    fetchedAt: now - 1,
    ...(country === undefined ? {} : { country }),
  });
  const mine = (fields: Partial<Item>) =>
    item({ ownPileId: "my-pile", ...fields });
  const total = (items: Item[], country?: string) =>
    listTotal(
      items.map((item) => ({ card: {}, item })),
      { sources },
      now,
      country,
    ).totals;

  it("leaves out Checked Cards, counting the priced ones", () => {
    const priced = mine({ manualPrice: price(500, "EUR") });
    const cards = [
      { card: {}, item: priced },
      { card: { checked: true as const }, item: priced },
      {
        card: { checked: true as const },
        item: item({ preview: { title: "T", site: "S", fetchedAt: 1 } }),
      },
    ];
    expect(listTotal(cards, { sources }, now)).toEqual({
      totals: [{ currency: "EUR", amount: 500 }],
      leftOut: 1,
    });
  });

  it("is one zero when every priced Card is Checked, in the currency that comes first", () => {
    const checked = (currency: string) => ({
      card: { checked: true as const },
      item: mine({ manualPrice: price(500, currency) }),
    });
    const cards = [
      checked("USD"),
      checked("RON"),
      { card: {}, item: item({}) },
    ];
    const zero = (currency: string) => ({
      totals: [{ currency, amount: 0 }],
      leftOut: 2,
    });
    expect(listTotal(cards, { sources }, now, "US")).toEqual(zero("USD"));
    // None of them has Germany's currency, so the first by code.
    expect(listTotal(cards, { sources }, now, "DE")).toEqual(zero("RON"));
    expect(listTotal(cards, { sources }, now)).toEqual(zero("RON"));
    expect(
      listTotal(
        [{ card: { checked: true }, item: item({}) }],
        { sources },
        now,
      ),
    ).toEqual({ totals: [], leftOut: 0 });
  });

  it("adds up per currency, the Store country's currency first, then by code", () => {
    const items = [
      mine({
        preview: {
          title: "a",
          site: "S",
          price: price(100, "USD"),
          fetchedAt: now,
        },
      }),
      mine({
        preview: {
          title: "b",
          site: "S",
          price: price(250, "RON"),
          fetchedAt: now,
        },
      }),
      mine({
        preview: {
          title: "c",
          site: "S",
          price: price(50, "EUR"),
          fetchedAt: now,
        },
      }),
      mine({
        preview: {
          title: "d",
          site: "S",
          price: price(25, "RON"),
          fetchedAt: now,
        },
      }),
    ];
    expect(total(items, "RO")).toEqual([
      { currency: "EUR", amount: 50 },
      { currency: "RON", amount: 275 },
      { currency: "USD", amount: 100 },
    ]);
    expect(total(items, "US").map((t) => t.currency)).toEqual([
      "USD",
      "EUR",
      "RON",
    ]);
    expect(total(items).map((t) => t.currency)).toEqual(["EUR", "RON", "USD"]);
  });

  it("adds the Manual price over the fetched one", () => {
    expect(total([mine({ manualPrice: manual })])).toEqual([
      { currency: "RON", amount: 2000 },
    ]);
  });

  it("counts stale and other-country Prices and a zero Price, and nothing for unpriced Items", () => {
    const old = { ...fetched, fetchedAt: 0, amount: 100 };
    const other = price(200, "EUR", "DE");
    const items = [
      mine({ preview: { title: "a", site: "S", price: old, fetchedAt: 0 } }),
      mine({
        preview: { title: "b", site: "S", price: other, fetchedAt: now },
      }),
      mine({ preview: { title: "c", site: "S", fetchedAt: now } }),
      item({}),
    ];
    expect(total(items, "RO")).toEqual([{ currency: "EUR", amount: 300 }]);
  });

  it("counts a film's Manual price", () => {
    expect(total([mine({ type: "film", manualPrice: manual })])).toEqual([
      { currency: "RON", amount: 2000 },
    ]);
  });

  it("gives a 0 total for free Cards, and none for no Prices", () => {
    const free = mine({
      preview: {
        title: "f",
        site: "S",
        price: price(0, "RON"),
        fetchedAt: now,
      },
    });
    expect(total([free])).toEqual([{ currency: "RON", amount: 0 }]);
    expect(total([])).toEqual([]);
  });
});

describe("formatListTotal", () => {
  it("joins the amounts with +, and shows a 0 total as an amount", () => {
    expect(
      formatListTotal(
        [
          { currency: "EUR", amount: 3599 },
          { currency: "USD", amount: 0 },
        ],
        "en-US",
      ),
    ).toBe("€35.99 + $0.00");
    expect(formatTotalAmount(0, "USD", "en-US")).toBe("$0.00");
    expect(formatListTotal([])).toBe("");
  });
});

describe("an amount typed in a Price field", () => {
  it("shows minor units in major units", () => {
    expect(majorAmountText(3599, "EUR")).toBe("35.99");
    expect(majorAmountText(1500, "JPY")).toBe("1500");
  });

  it("reads a point or a comma, in minor units", () => {
    expect(parseMinorAmount(" 35.99 ", "EUR")).toBe(3599);
    expect(parseMinorAmount("35,9", "EUR")).toBe(3590);
    expect(parseMinorAmount("0", "EUR")).toBe(0);
    expect(parseMinorAmount("1500", "JPY")).toBe(1500);
  });

  it("refuses what isn't an amount", () => {
    expect(parseMinorAmount("", "EUR")).toBeUndefined();
    expect(parseMinorAmount("-3", "EUR")).toBeUndefined();
    expect(parseMinorAmount("abc", "EUR")).toBeUndefined();
    expect(parseMinorAmount("1.2.3", "EUR")).toBeUndefined();
  });

  it("refuses more decimals than the currency has, and amounts too large to keep", () => {
    expect(parseMinorAmount("35.999", "EUR")).toBeUndefined();
    expect(parseMinorAmount("1500.5", "JPY")).toBeUndefined();
    expect(parseMinorAmount("99999999999999999", "EUR")).toBeUndefined();
  });
});
