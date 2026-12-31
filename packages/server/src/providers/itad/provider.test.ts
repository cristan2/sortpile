import { readFileSync } from "node:fs";
import {
  ITAD_SHOPS,
  itadShopOf,
  PRICE_MAX_AGE_MS,
  type FetchedPreview,
} from "@sortpile/core";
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
  createItadProvider,
  ITAD_DEFAULT_RETRY_AFTER_MS,
  itadTitleKey,
  lookupTitleOf,
  type ItadGameId,
} from "./provider.ts";

const NOW = 1_700_000_000_000;
const KEY = "test-key-not-real";
const FIXTURES = new URL("../../../test/fixtures/itad/", import.meta.url);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8"));
}

/** The owner's links (docs/measurements/I6.md), with the titles their pages gave on 2026-12-13. */
const GUNS = "https://www.humblebundle.com/store/guns-of-eschaton";
const DAWN_OF_WAR =
  "https://www.humblebundle.com/store/warhammer-40000-dawn-of-war-iv";
const HELLDIVERS = "https://www.fanatical.com/en/game/helldivers-2";
/** A Fanatical page for a game Fanatical doesn't sell (I6: no Fanatical id for it). */
const GUNS_AT_FANATICAL = "https://www.fanatical.com/en/game/guns-of-eschaton";
/** Its page wraps the title in a sentence, and IsThereAnyDeal has it without the colon (2026-12-19). */
const SILKSONG = "https://www.humblebundle.com/store/hollow-knight-silksong";
const NO_MATCH = "https://www.humblebundle.com/store/no-such-game";

const PAGE_TITLES: Readonly<Record<string, string>> = {
  "url:humblebundle.com/store/guns-of-eschaton":
    "Guns of Eschaton | Humble Bundle",
  "url:humblebundle.com/store/warhammer-40000-dawn-of-war-iv":
    "Warhammer 40,000: Dawn of War IV | Humble Bundle",
  "url:fanatical.com/en/game/helldivers-2":
    "HELLDIVERS™ 2 | PC Steam Game | Fanatical",
  "url:fanatical.com/en/game/guns-of-eschaton":
    "Guns of Eschaton | PC Steam Game | Fanatical",
  "url:humblebundle.com/store/hollow-knight-silksong":
    "Buy Hollow Knight: Silksong from the Humble Store | Humble Bundle",
  "url:humblebundle.com/store/no-such-game":
    "No Such Game sortpile fixture | Humble Bundle",
};

function answer(body: unknown, status = 200, headers = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

interface Call {
  readonly path: string;
  readonly params: URLSearchParams;
  readonly body: unknown;
  readonly key: string | null;
}

/**
 * Replays the recorded answers: the title lookup answers each title asked from
 * `lookup-id-title-pages.json`, and a Prices call the entries of the ids asked from its shop's
 * `prices-ro-shop-<id>.json`, whatever the country. `override` replaces every answer.
 */
function fakeItad(override?: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    const call: Call = {
      path: url.pathname,
      params: url.searchParams,
      body: JSON.parse(String(init?.body)),
      key: new Headers(init?.headers).get("ITAD-API-Key"),
    };
    calls.push(call);
    if (override) return override(call);
    const asked = call.body as string[];
    if (call.path === "/lookup/id/title/v1") {
      const titles = fixture("lookup-id-title-pages.json") as Record<
        string,
        string | null
      >;
      return answer(
        Object.fromEntries(asked.map((t) => [t, titles[t] ?? null])),
      );
    }
    if (call.path === "/games/prices/v3") {
      const entries = fixture(
        `prices-ro-shop-${call.params.get("shops")}.json`,
      ) as { id: string }[];
      return answer(entries.filter((e) => asked.includes(e.id)));
    }
    return answer({}, 404);
  };
  return { calls, fetch: fetchFn };
}

/**
 * Stands for the generic provider: each page's recorded title, or an error for any other key. Each page
 * also gives a Price of its own, which the real pages don't, to show that only IsThereAnyDeal's is kept.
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
            const title = PAGE_TITLES[key];
            return [
              key,
              title === undefined
                ? new Error("This site blocks automatic previews.")
                : {
                    title,
                    site: key.includes("fanatical")
                      ? "Fanatical"
                      : "Humble Bundle",
                    price: { amount: 1, currency: "USD", fetchedAt: NOW - 1 },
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

interface Setup {
  readonly services: PreviewServices;
  readonly itad: ReturnType<typeof fakeItad>;
  readonly pages: ReturnType<typeof fakePage>;
  readonly logs: string[];
  readonly idCache: MetadataCache<ItadGameId>;
  readonly clock: { now: number };
}

function setup(
  options: {
    env?: Record<string, string>;
    override?: (call: Call) => Response;
  } = {},
): Setup {
  const clock = { now: NOW };
  const now = () => clock.now;
  const cache = new MetadataCache<FetchedPreview>({
    path: ":memory:",
    now,
    freshMsOf: previewFreshMs,
  });
  const idCache = new MetadataCache<ItadGameId>({ path: ":memory:", now });
  closers.push(
    () => cache.close(),
    () => idCache.close(),
  );
  // No interval, so the tests don't wait for the rate limit.
  const queues = new ProviderQueues({
    ...PROVIDER_LIMITS,
    itad: { concurrency: 1, minIntervalMs: 0 },
  });
  const itad = fakeItad(options.override);
  const pages = fakePage();
  const logs: string[] = [];
  const provider = createItadProvider({
    page: pages.page,
    pageCache: cache,
    queues,
    idCache,
    env: options.env ?? { ITAD_API_KEY: KEY },
    fetch: itad.fetch,
    now,
    log: (message) => logs.push(message),
  });
  return {
    services: { cache, queues, providers: [provider] },
    itad,
    pages,
    logs,
    idCache,
    clock,
  };
}

async function previewsOf(
  s: Setup,
  urls: string[],
  country?: string,
): Promise<Record<string, FetchedPreview>> {
  return (await lookUpPreviews(urls, s.services, country)) as Record<
    string,
    FetchedPreview
  >;
}

describe("itadShopOf", () => {
  it.each([
    ["url:humblebundle.com/store/guns-of-eschaton", ITAD_SHOPS.humble],
    [
      "url:humblebundle.com/store/guns-of-eschaton?hmb_source=x",
      ITAD_SHOPS.humble,
    ],
    ["url:fanatical.com/en/game/helldivers-2", ITAD_SHOPS.fanatical],
    ["url:fanatical.com/pt-br/game/helldivers-2", ITAD_SHOPS.fanatical],
  ])("gives %s the shop %i", (key, shop) => {
    expect(itadShopOf(key)).toBe(shop);
  });

  it.each([
    "url:humblebundle.com/games/humble-15th-anniversary-indie-icons-showcase-holiday-encore",
    "url:humblebundle.com/books/ultimate-ai-agents-and-applications-manning-books-bookbundle",
    "url:humblebundle.com/store",
    "url:humblebundle.com/store/search",
    "url:humblebundle.com/store/search?sort=bestselling",
    "url:fanatical.com/en/pick-and-mix/build-your-own-killer-bundle",
    "url:fanatical.com/en/bundle/some-bundle",
    "url:example.com/store/guns-of-eschaton",
    "steam:app:620",
  ])("leaves %s to other providers", (key) => {
    expect(itadShopOf(key)).toBeUndefined();
  });
});

describe("lookupTitleOf", () => {
  it.each([
    ["Guns of Eschaton | Humble Bundle", "Guns of Eschaton"],
    [
      "Warhammer 40,000: Dawn of War IV | Humble Bundle",
      "Warhammer 40,000: Dawn of War IV",
    ],
    ["HELLDIVERS™ 2 | PC Steam Game | Fanatical", "HELLDIVERS 2"],
    ["Brand® Game©", "Brand Game"],
    [
      "Buy Hollow Knight: Silksong from the Humble Store | Humble Bundle",
      "Hollow Knight: Silksong",
    ],
    ["Buy Me a Game | Humble Bundle", "Buy Me a Game"],
  ])("reads %j as %j", (title, lookup) => {
    expect(lookupTitleOf(title)).toBe(lookup);
  });
});

describe("the ITAD provider", () => {
  it("gives Humble's discounted and full Prices, and Fanatical's, in the Store country", async () => {
    const s = setup();
    const previews = await previewsOf(s, [GUNS, DAWN_OF_WAR, HELLDIVERS], "RO");
    expect(previews[GUNS]).toEqual({
      title: "Guns of Eschaton | Humble Bundle",
      site: "Humble Bundle",
      price: {
        amount: 4499,
        currency: "EUR",
        originalAmount: 4999,
        fetchedAt: NOW,
        country: "RO",
      },
      country: "RO",
      fetchedAt: NOW,
    });
    expect(previews[DAWN_OF_WAR]?.price).toEqual({
      amount: 5999,
      currency: "EUR",
      fetchedAt: NOW,
      country: "RO",
    });
    expect(previews[HELLDIVERS]?.price).toEqual({
      amount: 3999,
      currency: "EUR",
      fetchedAt: NOW,
      country: "RO",
    });
  });

  it("asks once for the titles and once per shop, with the key in its header", async () => {
    const s = setup();
    await previewsOf(s, [GUNS, DAWN_OF_WAR, HELLDIVERS], "RO");
    expect(s.itad.calls.map((c) => [c.path, c.params.get("shops")])).toEqual([
      ["/lookup/id/title/v1", null],
      ["/games/prices/v3", "37"],
      ["/games/prices/v3", "6"],
    ]);
    expect(s.itad.calls[0]?.body).toEqual([
      "Guns of Eschaton",
      "Warhammer 40,000: Dawn of War IV",
      "HELLDIVERS 2",
    ]);
    expect(s.itad.calls[1]?.params.get("country")).toBe("RO");
    expect(s.itad.calls[1]?.params.has("vouchers")).toBe(false);
    for (const call of s.itad.calls) {
      expect(call.key).toBe(KEY);
      expect(call.params.toString()).not.toContain(KEY);
    }
  });

  it("asks again without the colon for a title that matched nothing, once", async () => {
    const s = setup();
    const previews = await previewsOf(s, [SILKSONG, DAWN_OF_WAR], "RO");
    expect(previews[SILKSONG]?.price).toEqual({
      amount: 1463,
      currency: "EUR",
      originalAmount: 1950,
      fetchedAt: NOW,
      country: "RO",
    });
    const lookups = () =>
      s.itad.calls
        .filter((c) => c.path === "/lookup/id/title/v1")
        .map((c) => c.body);
    const asked = [
      ["Hollow Knight: Silksong", "Warhammer 40,000: Dawn of War IV"],
      ["Hollow Knight Silksong"],
    ];
    expect(lookups()).toEqual(asked);
    // Both answers are cached, so another Store country asks for neither title again.
    await previewsOf(s, [SILKSONG], "DE");
    expect(lookups()).toEqual(asked);
  });

  it("gives no Price, and keeps the preview, for a title with no match or a game the shop doesn't sell", async () => {
    const s = setup();
    const previews = await previewsOf(s, [NO_MATCH, GUNS_AT_FANATICAL], "RO");
    expect(previews[NO_MATCH]).toEqual({
      title: "No Such Game sortpile fixture | Humble Bundle",
      site: "Humble Bundle",
      country: "RO",
      fetchedAt: NOW,
    });
    expect(previews[GUNS_AT_FANATICAL]).toMatchObject({
      title: "Guns of Eschaton | PC Steam Game | Fanatical",
      country: "RO",
    });
    expect(previews[GUNS_AT_FANATICAL]?.price).toBeUndefined();
    // No Humble Prices call: its only title matched nothing.
    expect(s.itad.calls.map((c) => c.params.get("shops"))).toEqual([null, "6"]);
    expect(
      s.idCache.get(itadTitleKey("No Such Game sortpile fixture")),
    ).toEqual({ ok: true, preview: null });
    expect(s.logs).toEqual([]);
    expect(previews[NO_MATCH]?.priceFailed).toBeUndefined();
  });

  it("asks a request without a country as the United States", async () => {
    const s = setup();
    const previews = await previewsOf(s, [GUNS]);
    expect(previews[GUNS]?.country).toBe("US");
    expect(s.itad.calls[1]?.params.get("country")).toBe("US");
  });

  it("caches the page once, the game id by title, and the Price per country", async () => {
    const s = setup();
    await previewsOf(s, [GUNS], "RO");
    await previewsOf(s, [GUNS], "RO");
    expect(s.itad.calls).toHaveLength(2);
    await previewsOf(s, [GUNS], "DE");
    // Another country: a new Prices call, but neither the page nor the title again.
    expect(s.itad.calls.map((c) => c.path)).toEqual([
      "/lookup/id/title/v1",
      "/games/prices/v3",
      "/games/prices/v3",
    ]);
    expect(s.pages.fetched).toEqual([
      "url:humblebundle.com/store/guns-of-eschaton",
    ]);
    expect(
      s.services.cache.get(
        countryKey("url:humblebundle.com/store/guns-of-eschaton", "DE"),
      ),
    ).toBeDefined();
  });

  it("asks for the Price again once it is a day old", async () => {
    const s = setup();
    await previewsOf(s, [GUNS], "RO");
    s.clock.now += PRICE_MAX_AGE_MS - 1;
    await previewsOf(s, [GUNS], "RO");
    expect(s.itad.calls).toHaveLength(2);
    s.clock.now += 1;
    const again = await previewsOf(s, [GUNS], "RO");
    expect(s.itad.calls).toHaveLength(3);
    expect(again[GUNS]?.price?.fetchedAt).toBe(s.clock.now);
  });

  it("keeps the preview without a Price, marked so the web app keeps its old one, and says why in the log, when IsThereAnyDeal fails", async () => {
    const s = setup({ override: () => answer({}, 500) });
    const previews = await previewsOf(s, [GUNS, HELLDIVERS], "RO");
    expect(previews[GUNS]).toMatchObject({
      title: "Guns of Eschaton | Humble Bundle",
      country: "RO",
      priceFailed: true,
    });
    expect(previews[HELLDIVERS]?.priceFailed).toBe(true);
    // Not kept: the next request asks IsThereAnyDeal again.
    await previewsOf(s, [GUNS], "RO");
    expect(s.itad.calls).toHaveLength(2);
    expect(previews[GUNS]?.price).toBeUndefined();
    expect(previews[HELLDIVERS]?.price).toBeUndefined();
    // Once per batch: the first request's and the second's.
    expect(s.logs).toEqual(
      Array(2).fill(
        "sortpile could not get Prices from IsThereAnyDeal: IsThereAnyDeal answered HTTP 500",
      ),
    );
    expect(s.logs.join()).not.toContain(KEY);
  });

  it("gives no Price when IsThereAnyDeal answers something else than prices", async () => {
    const s = setup({
      override: (call) =>
        call.path === "/lookup/id/title/v1"
          ? answer({
              "Guns of Eschaton": "019f1866-d9ce-7251-ab45-813d66f9927f",
            })
          : answer({ unexpected: true }),
    });
    const previews = await previewsOf(s, [GUNS], "RO");
    expect(previews[GUNS]?.price).toBeUndefined();
    expect(s.logs).toEqual([
      "sortpile could not get Prices from IsThereAnyDeal: IsThereAnyDeal gave no prices",
    ]);
  });

  it("waits as long as a 429's Retry-After asks before calling again", async () => {
    let limited = true;
    const s = setup({
      override: (call) =>
        limited
          ? answer({}, 429, { "retry-after": "30" })
          : call.path === "/lookup/id/title/v1"
            ? answer({
                "Guns of Eschaton": "019f1866-d9ce-7251-ab45-813d66f9927f",
              })
            : answer(fixture("prices-ro-shop-37.json")),
    });
    await previewsOf(s, [GUNS], "RO");
    expect(s.itad.calls).toHaveLength(1);
    limited = false;
    s.clock.now += 29_000;
    await previewsOf(s, [DAWN_OF_WAR], "RO");
    expect(s.itad.calls).toHaveLength(1);
    expect(s.logs.at(-1)).toContain("HTTP 429");
    s.clock.now += 1000;
    const previews = await previewsOf(s, [HELLDIVERS], "DE");
    expect(s.itad.calls.length).toBeGreaterThan(1);
    expect(previews[HELLDIVERS]).toMatchObject({ country: "DE" });
  });

  it("waits a minute after a 429 without Retry-After", async () => {
    const s = setup({ override: () => answer({}, 429) });
    await previewsOf(s, [GUNS], "RO");
    s.clock.now += ITAD_DEFAULT_RETRY_AFTER_MS - 1;
    await previewsOf(s, [GUNS], "DE");
    expect(s.itad.calls).toHaveLength(1);
    s.clock.now += 1;
    await previewsOf(s, [GUNS], "GB");
    expect(s.itad.calls).toHaveLength(2);
  });

  it("calls nothing without ITAD_API_KEY, and still gives the preview", async () => {
    const s = setup({ env: {} });
    const previews = await previewsOf(s, [GUNS], "RO");
    expect(previews[GUNS]).toMatchObject({
      title: "Guns of Eschaton | Humble Bundle",
    });
    expect(previews[GUNS]?.price).toBeUndefined();
    expect(s.itad.calls).toEqual([]);
    expect(s.logs).toEqual([
      "sortpile has no ITAD_API_KEY, so it gets no Prices from IsThereAnyDeal",
    ]);
  });

  it("answers a page's failure as the generic provider would", async () => {
    const s = setup();
    const url = "https://www.humblebundle.com/store/blocked";
    const previews = await lookUpPreviews([url], s.services, "RO");
    expect(previews[url]).toEqual({
      error: "This site blocks automatic previews.",
    });
    expect(s.itad.calls).toEqual([]);
  });
});
