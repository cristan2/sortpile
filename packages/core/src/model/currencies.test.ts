import { describe, expect, it } from "vitest";
import {
  CURRENCIES,
  DEFAULT_PREFERRED_CURRENCIES,
  isKnownCurrency,
  preferredCurrenciesOf,
} from "./currencies.ts";
import { STORE_COUNTRIES } from "./countries.ts";

describe("CURRENCIES", () => {
  it("is sorted, without repeats, of three-letter codes", () => {
    expect([...CURRENCIES].sort()).toEqual([...CURRENCIES]);
    expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length);
    for (const code of CURRENCIES) expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it("holds RON and every Store country's currency", () => {
    expect(CURRENCIES).toContain("RON");
    for (const country of STORE_COUNTRIES)
      expect(CURRENCIES).toContain(country.currency);
  });

  it("recognises its codes only", () => {
    expect(isKnownCurrency("RON")).toBe(true);
    expect(isKnownCurrency("ron")).toBe(false);
    expect(isKnownCurrency("XXX")).toBe(false);
    expect(isKnownCurrency(5)).toBe(false);
  });
});

describe("preferredCurrenciesOf", () => {
  it("gives EUR and RON while the setting is missing, and keeps an empty one empty", () => {
    expect(preferredCurrenciesOf({})).toEqual(["EUR", "RON"]);
    expect(DEFAULT_PREFERRED_CURRENCIES.every(isKnownCurrency)).toBe(true);
    expect(preferredCurrenciesOf({ preferredCurrencies: [] })).toEqual([]);
    expect(preferredCurrenciesOf({ preferredCurrencies: ["USD"] })).toEqual([
      "USD",
    ]);
  });
});
