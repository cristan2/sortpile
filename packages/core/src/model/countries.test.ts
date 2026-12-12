import { describe, expect, it } from "vitest";
import {
  isCountryCode,
  STORE_COUNTRIES,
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
