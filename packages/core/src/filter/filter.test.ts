import { describe, expect, it } from "vitest";
import {
  filterFields,
  type FilterField,
  type Item,
  type Price,
  type StoreFacts,
} from "../model/types.ts";
import {
  activeFilters,
  filterFact,
  filterMatcher,
  knownFilterFields,
  withFilterChoice,
} from "./filter.ts";

const price = (amount: number, originalAmount?: number): Price => ({
  amount,
  currency: "EUR",
  ...(originalAmount === undefined ? {} : { originalAmount }),
  fetchedAt: 0,
});

const item = (
  storeFacts?: StoreFacts,
  prices: { fetched?: Price; manual?: Price; inOwnPile?: boolean } = {},
): Item => ({
  id: "i",
  createdAt: 0,
  updatedAt: 0,
  targetUrl: "https://store.example/i",
  metadataMode: "target",
  preview: {
    title: "I",
    site: "Store",
    fetchedAt: 0,
    ...(storeFacts && { storeFacts }),
    ...(prices.fetched && { price: prices.fetched }),
  },
  ...(prices.manual && { manualPrice: prices.manual }),
  providerTags: [],
  userTags: [],
  origins: [],
  ...(prices.inOwnPile !== false && { ownPileId: "my-pile" }),
});

/** An Item that has the field, and one that doesn't; `item()` has no data for any. */
const examples: Record<FilterField, { yes: Item; no: Item }> = {
  released: {
    yes: item({ comingSoon: false }),
    no: item({ comingSoon: true }),
  },
  hasDemo: { yes: item({ hasDemo: true }), no: item({ hasDemo: false }) },
  earlyAccess: {
    yes: item({ earlyAccess: true }),
    no: item({ earlyAccess: false }),
  },
  vrSupported: {
    yes: item({ vrSupported: true }),
    no: item({ vrSupported: false }),
  },
  vrOnly: { yes: item({ vrOnly: true }), no: item({ vrOnly: false }) },
  onSale: {
    yes: item(undefined, { fetched: price(500, 1000) }),
    no: item(undefined, { fetched: price(1000) }),
  },
};

describe.each(filterFields)("the field %s", (field) => {
  const { yes, no } = examples[field];
  const unknown = item();

  it("is yes, no or unknown", () => {
    expect(
      [yes, no, unknown].map((each) => filterFact(each, field, {})),
    ).toEqual([true, false, undefined]);
  });

  it("keeps only yes with Include, and hides only yes with Exclude", () => {
    const include = filterMatcher({ [field]: "include" }, {});
    const exclude = filterMatcher({ [field]: "exclude" }, {});
    expect([yes, no, unknown].map(include)).toEqual([true, false, false]);
    expect([yes, no, unknown].map(exclude)).toEqual([false, true, true]);
  });
});

describe("On sale", () => {
  it("is of the Price the Item shows: a Manual price has no discount", () => {
    const both = item(undefined, {
      fetched: price(500, 1000),
      manual: price(700),
    });
    expect(filterFact(both, "onSale", {})).toBe(false);
  });

  it("is unknown when no Pile of the Item includes prices", () => {
    const hidden = item(undefined, {
      fetched: price(500, 1000),
      inOwnPile: false,
    });
    expect(filterFact(hidden, "onSale", {})).toBeUndefined();
  });
});

describe("filterMatcher", () => {
  it("needs every active field to pass", () => {
    const matches = filterMatcher(
      { hasDemo: "include", released: "exclude" },
      {},
    );
    expect(matches(item({ hasDemo: true, comingSoon: true }))).toBe(true);
    expect(matches(item({ hasDemo: true }))).toBe(true);
    expect(matches(item({ hasDemo: true, comingSoon: false }))).toBe(false);
    expect(matches(item({ hasDemo: false, comingSoon: true }))).toBe(false);
  });

  it("passes everything with no filter", () => {
    expect(filterMatcher(null, {})(item())).toBe(true);
  });
});

describe("withFilterChoice", () => {
  it("sets, changes and turns off a field, and gives null for the last", () => {
    const one = withFilterChoice(null, "vrOnly", "include");
    const two = withFilterChoice(one, "hasDemo", "exclude");
    expect(two).toEqual({ vrOnly: "include", hasDemo: "exclude" });
    expect(withFilterChoice(two, "hasDemo", "include")).toEqual({
      vrOnly: "include",
      hasDemo: "include",
    });
    expect(withFilterChoice(two, "hasDemo", null)).toEqual(one);
    expect(withFilterChoice(one, "vrOnly", null)).toBeNull();
    expect(withFilterChoice(null, "vrOnly", null)).toBeNull();
  });

  it("gives the same data whatever order the fields were set in", () => {
    const set = (first: FilterField, second: FilterField) =>
      JSON.stringify(
        withFilterChoice(
          withFilterChoice(null, first, "include"),
          second,
          "include",
        ),
      );
    expect(set("onSale", "released")).toBe(set("released", "onSale"));
  });
});

describe("activeFilters", () => {
  it("lists them in the fields' order", () => {
    expect(activeFilters({ onSale: "exclude", released: "include" })).toEqual([
      ["released", "include"],
      ["onSale", "exclude"],
    ]);
    expect(activeFilters(null)).toEqual([]);
  });
});

describe("knownFilterFields", () => {
  it("counts who has each field, and leaves out a field nobody has data for", () => {
    const items = [
      item({ comingSoon: false, hasDemo: false }),
      item({ comingSoon: false }),
      item({ comingSoon: true }),
      item(),
    ];
    expect([...knownFilterFields(items, {})]).toEqual([
      ["released", 2],
      ["hasDemo", 0],
    ]);
    expect(knownFilterFields([item()], {}).size).toBe(0);
  });
});
