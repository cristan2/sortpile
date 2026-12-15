import { readFileSync } from "node:fs";
import { PRICE_MAX_AGE_MS, type FetchedPreview } from "@sortpile/core";
import { afterEach, describe, expect, it } from "vitest";
import { MetadataCache, previewFreshMs } from "../../cache.ts";
import {
  countryKey,
  lookUpPreviews,
  type PreviewServices,
} from "../../previews.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "../../queue.ts";
import type { Provider } from "../provider.ts";
import {
  createGogProvider,
  GOG_PRICES_BATCH_SIZE,
  gogCurrenciesKey,
  gogCurrencyFor,
  minorUnitsOf,
  type GogCurrencies,
} from "./provider.ts";

const NOW = 1_700_000_000_000;
const FIXTURES = new URL("../../../test/fixtures/gog/", import.meta.url);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8"));
}

const CYBERPUNK = "https://www.gog.com/en/game/cyberpunk_2077";
const WITCHER = "https://www.gog.com/en/game/the_witcher";
/** Fallout Classic's product id `1`: delisted, so GOG leaves it out of `items` (G1 §4.1). */
const DELISTED = "https://www.gog.com/en/game/fallout_classic";
/** A page with no JSON-LD `sku`, so no product id. */
const NO_ID = "https://www.gog.com/en/game/no_id";

const PAGES: Readonly<Record<string, { title: string; id?: string }>> = {
  "gog:slug:cyberpunk_2077": { title: "Cyberpunk 2077", id: "2093619782" },
  "gog:slug:the_witcher": { title: "The Witcher", id: "1207658924" },
  "gog:slug:fallout_classic": { title: "Fallout Classic", id: "1" },
  "gog:slug:no_id": { title: "No Id" },
};

/** The recorded answer without `currency` for each country (G1's `prices-*.json`). */
const RECORDED: Readonly<Record<string, string>> = {
  RO: "prices-ro-all-currencies.json",
  US: "prices-us.json",
};

interface PricesFixture {
  _embedded: {
    items: {
      _embedded: {
        prices: { currency: { code: string } }[];
        product: { id: number };
      };
    }[];
  };
}

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Replays G1's recorded answers: the country's answer without `currency`, cut to the ids asked and, with
 * `currency`, to that currency, as GOG answers. A currency the country isn't sold in answers the recorded
 * HTTP 400, and an unknown country its own. `override` replaces every answer.
 */
function fakeGog(override?: (url: URL) => Response) {
  const calls: URL[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);
    if (override) return override(url);
    const recorded = RECORDED[url.searchParams.get("countryCode") ?? ""];
    if (recorded === undefined) {
      return answer(fixture("prices-xx-invalid-country.json"), 400);
    }
    const ids = (url.searchParams.get("ids") ?? "").split(",");
    const currency = url.searchParams.get("currency");
    const all = fixture(recorded) as PricesFixture;
    const sold = new Set(
      all._embedded.items.flatMap((i) =>
        i._embedded.prices.map((p) => p.currency.code),
      ),
    );
    if (currency !== null && !sold.has(currency)) {
      return answer(fixture("prices-ro-jpy-unsupported.json"), 400);
    }
    const items = all._embedded.items
      .filter((i) => ids.includes(String(i._embedded.product.id)))
      .map((i) => ({
        _embedded: {
          ...i._embedded,
          prices: i._embedded.prices.filter(
            (p) => currency === null || p.currency.code === currency,
          ),
        },
      }));
    return answer({ _embedded: { items } });
  };
  return { calls, fetch: fetchFn };
}

/**
 * Stands for the generic provider: each page's title and product id, or an error for any other key. Each
 * page also gives a Price of its own, the server's country's, to show that only GOG's is kept.
 */
function fakePage() {
  const fetched: string[] = [];
  const page: Provider = {
    name: "generic",
    maxBatch: 1,
    handles: () => true,
    fetchMany(keys) {
      fetched.push(...keys);
      return Promise.resolve(
        new Map(
          keys.map((key) => {
            const many = /^gog:slug:many_(\d+)$/.exec(key)?.[1];
            const known =
              many === undefined ? PAGES[key] : { title: key, id: many };
            return [
              key,
              known === undefined
                ? new Error("This site blocks automatic previews.")
                : {
                    title: known.title,
                    site: "GOG.com",
                    price: {
                      amount: 7155,
                      currency: "RON",
                      fetchedAt: NOW - 1,
                    },
                    ...(known.id === undefined
                      ? {}
                      : { gogProductId: known.id }),
                    fetchedAt: NOW - 1,
                  },
            ];
          }),
        ),
      );
    },
  };
  return { page, fetched };
}

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

function setup(options: { override?: (url: URL) => Response } = {}) {
  const clock = { now: NOW };
  const now = () => clock.now;
  const cache = new MetadataCache<FetchedPreview>({
    path: ":memory:",
    now,
    freshMsOf: previewFreshMs,
  });
  const currencyCache = new MetadataCache<GogCurrencies>({
    path: ":memory:",
    now,
  });
  closers.push(
    () => cache.close(),
    () => currencyCache.close(),
  );
  const gog = fakeGog(options.override);
  const pages = fakePage();
  const logs: string[] = [];
  const provider = createGogProvider({
    page: pages.page,
    pageCache: cache,
    queues: new ProviderQueues(PROVIDER_LIMITS),
    currencyCache,
    fetch: gog.fetch,
    now,
    log: (message) => logs.push(message),
  });
  const services: PreviewServices = {
    cache,
    queues: new ProviderQueues(PROVIDER_LIMITS),
    providers: [provider],
  };
  return { services, gog, pages, logs, currencyCache, clock };
}

describe("minorUnitsOf", () => {
  it("reads GOG's two decimals as the currency's minor units", () => {
    expect(minorUnitsOf("7155 RON", "RON")).toBe(7155);
    expect(minorUnitsOf("1349 EUR", "EUR")).toBe(1349);
    // G1 §4.1: ¥8,778, and a JPY Price has no minor digits.
    expect(minorUnitsOf("877800 JPY", "JPY")).toBe(8778);
  });

  it("refuses an amount in another currency or not a number", () => {
    expect(minorUnitsOf("7155 RON", "EUR")).toBeUndefined();
    expect(minorUnitsOf("71.55 RON", "RON")).toBeUndefined();
    expect(minorUnitsOf(7155, "RON")).toBeUndefined();
  });
});

describe("gogCurrencyFor", () => {
  it("takes the Store country table's currency when GOG sells the country in it", () => {
    // Romania: Steam's EUR, though GOG's page serves RON there.
    expect(gogCurrencyFor("RO", ["RON", "EUR", "USD"])).toBe("EUR");
    expect(gogCurrencyFor("US", ["USD"])).toBe("USD");
  });

  it("takes GOG's first currency otherwise", () => {
    // Chile is CLP in the table; GOG sells it in USD only here.
    expect(gogCurrencyFor("CL", ["USD"])).toBe("USD");
    expect(gogCurrencyFor("CL", [])).toBeUndefined();
  });
});

describe("the GOG provider", () => {
  it("gives Romania its regional Price in EUR, with the discount, learning its currencies once", async () => {
    const { services, gog, currencyCache } = setup();
    const result = await lookUpPreviews([CYBERPUNK, WITCHER], services, "RO");
    expect(result[CYBERPUNK]).toEqual({
      title: "Cyberpunk 2077",
      site: "GOG.com",
      gogProductId: "2093619782",
      price: {
        amount: 1349,
        currency: "EUR",
        originalAmount: 4499,
        fetchedAt: NOW,
        country: "RO",
      },
      country: "RO",
      fetchedAt: NOW,
    });
    expect(result[WITCHER]).toMatchObject({
      price: { amount: 89, currency: "EUR", originalAmount: 599 },
    });
    // One call, without a currency: it gave every currency Romania is sold in.
    expect(gog.calls).toHaveLength(1);
    expect(gog.calls[0]?.searchParams.get("currency")).toBeNull();
    expect(gog.calls[0]?.searchParams.get("countryCode")).toBe("RO");
    expect(currencyCache.get(gogCurrenciesKey("RO"))).toEqual({
      ok: true,
      preview: ["EUR", "RON", "USD"],
    });
  });

  it("asks in the cached currency once the country's currencies are known", async () => {
    const { services, gog, clock } = setup();
    await lookUpPreviews([CYBERPUNK], services, "RO");
    clock.now += PRICE_MAX_AGE_MS + 1; // The Price is stale; the currencies aren't.
    const result = await lookUpPreviews([CYBERPUNK], services, "RO");
    expect(gog.calls[1]?.searchParams.get("currency")).toBe("EUR");
    expect(result[CYBERPUNK]).toMatchObject({
      price: { amount: 1349, currency: "EUR" },
    });
  });

  it("asks again for another Store country, with that country's Price and currency", async () => {
    const { services, gog, pages } = setup();
    await lookUpPreviews([CYBERPUNK], services, "RO");
    const result = await lookUpPreviews([CYBERPUNK], services, "US");
    expect(result[CYBERPUNK]).toMatchObject({
      price: {
        amount: 1799,
        currency: "USD",
        originalAmount: 5999,
        country: "US",
      },
      country: "US",
    });
    expect(gog.calls.map((c) => c.searchParams.get("countryCode"))).toEqual([
      "RO",
      "US",
    ]);
    // The page itself is fetched once for both countries.
    expect(pages.fetched).toEqual(["gog:slug:cyberpunk_2077"]);
    expect(
      services.cache.get(countryKey("gog:slug:cyberpunk_2077", "US")),
    ).toMatchObject({ ok: true });
  });

  it("gives a product GOG doesn't sell, or a page without a product id, no Price and no failure", async () => {
    const { services, gog } = setup();
    const result = await lookUpPreviews([DELISTED, NO_ID], services, "US");
    for (const url of [DELISTED, NO_ID]) {
      expect(result[url]).not.toHaveProperty("price");
      expect(result[url]).not.toHaveProperty("priceFailed");
      expect(result[url]).toMatchObject({ country: "US" });
    }
    // Only the page with a product id is asked about.
    expect(gog.calls[0]?.searchParams.get("ids")).toBe("1");
  });

  it("marks priceFailed and keeps the page's Price out when GOG fails, and logs it", async () => {
    const { services, logs } = setup({ override: () => answer({}, 503) });
    const result = await lookUpPreviews([CYBERPUNK], services, "RO");
    expect(result[CYBERPUNK]).toMatchObject({
      title: "Cyberpunk 2077",
      priceFailed: true,
      country: "RO",
    });
    expect(result[CYBERPUNK]).not.toHaveProperty("price");
    expect(logs).toEqual([
      "sortpile could not get Prices from GOG: GOG answered HTTP 503",
    ]);
  });

  it("marks only the pages it asked about priceFailed when GOG fails", async () => {
    const { services } = setup({ override: () => answer({}, 503) });
    const result = await lookUpPreviews([CYBERPUNK, NO_ID], services, "RO");
    expect(result[CYBERPUNK]).toMatchObject({ priceFailed: true });
    expect(result[NO_ID]).not.toHaveProperty("priceFailed");
    // So the page without a product id is cached like any other answer.
    expect(
      services.cache.get(countryKey("gog:slug:no_id", "RO")),
    ).toMatchObject({ ok: true });
  });

  it("forgets a refused currency list even when the answer again names none", async () => {
    const { services, currencyCache } = setup({
      override: (url) =>
        url.searchParams.get("currency") === null
          ? answer({ _embedded: { items: [] } })
          : answer(fixture("prices-ro-jpy-unsupported.json"), 400),
    });
    currencyCache.put(gogCurrenciesKey("RO"), { ok: true, preview: ["JPY"] });
    await lookUpPreviews([CYBERPUNK], services, "RO");
    expect(currencyCache.get(gogCurrenciesKey("RO"))).toEqual({
      ok: true,
      preview: [],
    });
  });

  it("learns the currencies again when GOG no longer sells the country in the cached one", async () => {
    const { services, gog, currencyCache } = setup();
    currencyCache.put(gogCurrenciesKey("RO"), {
      ok: true,
      preview: ["JPY"],
    });
    const result = await lookUpPreviews([CYBERPUNK], services, "RO");
    expect(gog.calls.map((c) => c.searchParams.get("currency"))).toEqual([
      "JPY",
      null,
    ]);
    expect(result[CYBERPUNK]).toMatchObject({
      price: { amount: 1349, currency: "EUR" },
    });
  });

  it("names GOG's reason when it refuses the country", async () => {
    const { services, logs } = setup();
    const result = await lookUpPreviews([CYBERPUNK], services, "XX");
    expect(result[CYBERPUNK]).toMatchObject({ priceFailed: true });
    expect(logs).toEqual([
      "sortpile could not get Prices from GOG: GOG answered HTTP 400: INVALID_COUNTRY_CODE",
    ]);
  });

  it("passes a page's error through", async () => {
    const { services, gog } = setup();
    const url = "https://www.gog.com/en/game/blocked";
    const result = await lookUpPreviews([url], services, "RO");
    expect(result[url]).toEqual({
      error: "This site blocks automatic previews.",
    });
    expect(gog.calls).toHaveLength(0);
  });

  it("asks for at most 100 product ids per call", async () => {
    const { services, gog } = setup({
      override: () => answer({ _embedded: { items: [] } }),
    });
    const keys = Array.from(
      { length: GOG_PRICES_BATCH_SIZE + 1 },
      (_, i) => `gog:slug:many_${i + 1}`,
    );
    const results = await services.providers[0]!.fetchMany(keys, "RO");
    expect(results.size).toBe(keys.length);
    expect(
      gog.calls.map((c) => c.searchParams.get("ids")?.split(",").length),
    ).toEqual([GOG_PRICES_BATCH_SIZE, 1]);
  });
});
