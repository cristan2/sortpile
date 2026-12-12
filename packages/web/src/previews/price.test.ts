import type { Price } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  discountText,
  majorAmountText,
  parseMinorAmount,
  priceFace,
} from "./price.ts";

const DAY = Date.UTC(2026, 11, 1);
const sale: Price = {
  amount: 2159,
  currency: "EUR",
  originalAmount: 3599,
  fetchedAt: DAY,
};

describe("priceFace", () => {
  it("shows nothing for no Price", () => {
    expect(priceFace(undefined, "en-US")).toBeUndefined();
  });

  it("shows a fetched Price with its discount", () => {
    expect(
      priceFace({ price: sale, manual: false, stale: false }, "en-US"),
    ).toEqual({ text: "€21.59", manual: false, discount: "−40%" });
  });

  it("shows a Manual price with the fetched one beside it", () => {
    const manual: Price = { amount: 1000, currency: "EUR", fetchedAt: DAY };
    expect(
      priceFace(
        { price: manual, manual: true, fetched: sale, stale: true },
        "en-US",
      ),
    ).toEqual({
      text: "€10.00",
      manual: true,
      fetched: { text: "€21.59", title: "Fetched: €21.59 (12/1/2026)" },
    });
  });

  it("says when a fetched Price shown is stale", () => {
    expect(
      priceFace({ price: sale, manual: false, stale: true }, "en-US")?.stale,
    ).toBe("Price from 12/1/2026. Couldn't update it.");
  });

  it("formats in the locale given", () => {
    expect(
      priceFace({ price: sale, manual: false, stale: false }, "ro-RO")?.text,
    ).toBe("21,59 €");
  });
});

describe("discountText", () => {
  it("is undefined without a discount", () => {
    expect(
      discountText({ amount: 100, currency: "EUR", fetchedAt: DAY }),
    ).toBeUndefined();
  });
});

describe("the editor's amount", () => {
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
