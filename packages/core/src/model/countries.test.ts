import { describe, expect, it } from "vitest";
import {
  isCountryCode,
  STORE_COUNTRIES,
  storeCountryCode,
  storeCountryOf,
  storeCountryOfLocale,
} from "./countries.ts";

describe("Store countries", () => {
  it("prices the measured countries in Steam's currencies", () => {
    expect(storeCountryOf("RO").currency).toBe("EUR");
    expect(storeCountryOf("DE").currency).toBe("EUR");
    expect(storeCountryOf("GB").currency).toBe("GBP");
    expect(storeCountryOf("US").currency).toBe("USD");
  });

  it("prices European countries without a Steam currency in EUR, and Iceland in USD", () => {
    for (const code of ["AL", "CZ", "RS", "MC"]) {
      expect(storeCountryOf(code).currency).toBe("EUR");
    }
    expect(storeCountryOf("IS").currency).toBe("USD");
    expect(storeCountryOf("LI").currency).toBe("CHF");
  });

  it("keeps the countries of Steam's regional USD groups, which pay their own prices", () => {
    for (const code of ["VE", "IQ", "UZ", "LK", "TR"]) {
      expect(storeCountryOf(code)).toMatchObject({ code, currency: "USD" });
    }
  });

  it("has each country once, with a two-letter code and a currency code", () => {
    const codes = STORE_COUNTRIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const { code, name, currency } of STORE_COUNTRIES) {
      expect(isCountryCode(code)).toBe(true);
      expect(name).not.toBe("");
      expect(currency).toMatch(/^[A-Z]{3}$/);
    }
  });

  it("falls back to the United States for an unknown or missing code", () => {
    expect(storeCountryOf("ZZ").code).toBe("US");
    expect(storeCountryOf(undefined).code).toBe("US");
    expect(storeCountryOf("ro").code).toBe("RO");
  });

  it("leaves a country that pays the standard USD prices to the fallback", () => {
    expect(storeCountryOf("NG").code).toBe("US");
  });

  it("gives a request the setting, else the locale's country, else the fallback", () => {
    expect(storeCountryCode("RO", "en-GB")).toBe("RO");
    expect(storeCountryCode("NG", "en-GB")).toBe("US");
    expect(storeCountryCode(undefined, "en-GB")).toBe("GB");
    expect(storeCountryCode(undefined, "en-NG")).toBe("US");
    expect(storeCountryCode(undefined, undefined)).toBe("US");
  });

  it("reads a country from a locale", () => {
    expect(storeCountryOfLocale("ro-RO")).toBe("RO");
    expect(storeCountryOfLocale("en-GB")).toBe("GB");
    expect(storeCountryOfLocale("de")).toBe("DE");
    expect(storeCountryOfLocale("en-AQ")).toBeUndefined();
    expect(storeCountryOfLocale("not a locale")).toBeUndefined();
  });

  it("tells a two-letter code from anything else", () => {
    expect(isCountryCode("RO")).toBe(true);
    expect(isCountryCode("ro")).toBe(false);
    expect(isCountryCode("ROU")).toBe(false);
    expect(isCountryCode(40)).toBe(false);
  });
});
