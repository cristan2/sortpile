import { readFileSync } from "node:fs";
import { PRICE_MAX_AGE_MS, type FetchedPreview } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { MetadataCache, previewFreshMs, UncachedError } from "../../cache.ts";
import { countryKey, lookUpPreviews } from "../../previews.ts";
import { ProviderQueues } from "../../queue.ts";
import {
  createSteamProvider,
  NOT_ON_STORE,
  STEAM_COUNTRY_CODE,
  STEAM_LANGUAGE,
  tagNamesKey,
  type SteamProviderOptions,
  type SteamTagNames,
} from "./provider.ts";

const NOW = 1_700_000_000_000;
const FIXTURES = new URL("../../../test/fixtures/steam/", import.meta.url);

function fixture(name: string): { response: Record<string, unknown> } {
  return JSON.parse(readFileSync(new URL(name, FIXTURES), "utf8")) as {
    response: Record<string, unknown>;
  };
}

interface RecordedItem {
  readonly id: number;
}
const ITEMS = fixture("get-items.json").response[
  "store_items"
] as RecordedItem[];
const TAG_LIST = fixture("get-tag-list.json");

/** GetItems' answers with Prices, by country: Dota 2 (free), Portal 2 (full price), Hollow Knight (−50%). */
const PRICED: Readonly<Record<string, RecordedItem[]>> = Object.fromEntries(
  ["US", "RO", "JP"].map((country) => [
    country,
    fixture(`get-items-prices-${country}.json`).response[
      "store_items"
    ] as RecordedItem[],
  ]),
);
const DOTA = "steam:app:570";
const PORTAL = "steam:app:620";
const HOLLOW_KNIGHT = "steam:app:367520";

/** Steam's answer to an appid it doesn't know, as recorded for 99999999. */
function missing(id: number) {
  return {
    item_type: 0,
    id,
    success: 15,
    visible: false,
    name: "",
    store_url_path: "app/0/",
    store_url_slug: "",
    appid: 0,
  };
}

function answer(body: unknown, eresult: number, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "x-eresult": `${eresult}` },
  });
}

interface FakeSteam {
  readonly fetch: typeof fetch;
  /** The `input_json` of every GetItems call. */
  readonly getItems: {
    ids: { appid: number }[];
    context: Record<string, string>;
  }[];
  getTagList: number;
}

/**
 * Replays T2's recordings: GetItems answers each asked appid with its entry recorded with Prices for the
 * country asked for, or else its entry from T2, or else Steam's entry for a missing appid. `override` replaces the answer to one endpoint.
 */
function fakeSteam(
  override: { getItems?: () => Response; getTagList?: () => Response } = {},
): FakeSteam {
  const steam: FakeSteam = {
    getItems: [],
    getTagList: 0,
    fetch: (input) => {
      const url = new URL(
        typeof input === "string" || input instanceof URL ? input : input.url,
      );
      if (url.pathname === "/IStoreBrowseService/GetItems/v1") {
        const request = JSON.parse(
          url.searchParams.get("input_json") ?? "",
        ) as FakeSteam["getItems"][number];
        steam.getItems.push(request);
        if (override.getItems) return Promise.resolve(override.getItems());
        const priced = PRICED[request.context["country_code"] ?? ""] ?? [];
        const storeItems = request.ids.map(
          ({ appid }) =>
            priced.find((item) => item.id === appid) ??
            ITEMS.find((item) => item.id === appid) ??
            missing(appid),
        );
        return Promise.resolve(
          answer({ response: { store_items: storeItems } }, 1),
        );
      }
      if (url.pathname === "/IStoreService/GetTagList/v1") {
        steam.getTagList++;
        expect(url.searchParams.get("language")).toBe(STEAM_LANGUAGE);
        if (override.getTagList) return Promise.resolve(override.getTagList());
        return Promise.resolve(answer(TAG_LIST, 1));
      }
      return Promise.resolve(new Response("Not found", { status: 404 }));
    },
  };
  return steam;
}

function provider(
  steam: FakeSteam,
  options: Partial<SteamProviderOptions> = {},
) {
  return createSteamProvider({
    tagCache: new MetadataCache<SteamTagNames>({
      path: ":memory:",
      now: () => NOW,
    }),
    fetch: steam.fetch,
    now: () => NOW,
    ...options,
  });
}

async function fetchOne(key: string, steam = fakeSteam(), country?: string) {
  return (await provider(steam).fetchMany([key], country)).get(key);
}

async function priceOf(key: string, country?: string) {
  return ((await fetchOne(key, fakeSteam(), country)) as FetchedPreview).price;
}

describe("the Steam provider", () => {
  it("handles only Steam app keys", () => {
    const steam = provider(fakeSteam());
    expect(steam.handles("steam:app:620")).toBe(true);
    expect(steam.handles("steam:app:abc")).toBe(false);
    expect(steam.handles("gog:slug:portal")).toBe(false);
    expect(steam.handles("url:store.steampowered.com/app/abc")).toBe(false);
  });

  it("maps a store item to a preview with its Provider tags", async () => {
    const steam = fakeSteam();
    expect(await fetchOne("steam:app:620", steam)).toEqual({
      title: "Portal 2",
      site: "Steam",
      imageUrl:
        "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/faffc0f560786e2f05104a8d2fac837c6969bf13/header.jpg?t=1790187113",
      rating: 98,
      ratingLabel: "Overwhelmingly Positive",
      releaseDate: "2011-04-18",
      description:
        'The "Perpetual Testing Initiative" has been expanded to allow you to design co-op puzzles for you and your friends!',
      price: { amount: 999, currency: "USD", fetchedAt: NOW, country: "US" },
      country: "US",
      // The Prices recording has no `platforms`.
      storeFacts: {
        earlyAccess: false,
        comingSoon: false,
        hasDemo: false,
        productKind: "game",
      },
      fetchedAt: NOW,
      providerTags: expect.arrayContaining(["Puzzle"]) as string[],
    });
    expect(steam.getItems[0]?.context).toEqual({
      language: STEAM_LANGUAGE,
      country_code: STEAM_COUNTRY_CODE,
    });
  });

  it("asks for the country it is given, in that country's currency", async () => {
    const steam = fakeSteam();
    const preview = (await fetchOne(PORTAL, steam, "RO")) as FetchedPreview;
    expect(steam.getItems[0]?.context["country_code"]).toBe("RO");
    expect(preview.price).toEqual({
      amount: 969,
      currency: "EUR",
      fetchedAt: NOW,
      country: "RO",
    });
  });

  it("gives a discounted game its original amount", async () => {
    expect(await priceOf(HOLLOW_KNIGHT, "US")).toMatchObject({
      amount: 749,
      originalAmount: 1499,
      currency: "USD",
    });
    expect(await priceOf(HOLLOW_KNIGHT, "RO")).toMatchObject({
      amount: 739,
      originalAmount: 1479,
      currency: "EUR",
    });
  });

  it("prices a free game at 0, and gives a game with no Price none", async () => {
    expect(await priceOf(DOTA, "RO")).toEqual({
      amount: 0,
      currency: "EUR",
      fetchedAt: NOW,
      country: "RO",
    });
    // The T2 recording of Hades II has no purchase option and isn't free.
    expect(await priceOf("steam:app:1145350")).toBeUndefined();
  });

  it("gives every preview the Store country it answered for, with or without a Price", async () => {
    expect(
      ((await fetchOne(DOTA, fakeSteam(), "RO")) as FetchedPreview).country,
    ).toBe("RO");
    const unpriced = (await fetchOne("steam:app:1145350")) as FetchedPreview;
    expect(unpriced.price).toBeUndefined();
    expect(unpriced.country).toBe(STEAM_COUNTRY_CODE);
    // A country the table leaves out is answered as the fallback.
    expect(
      ((await fetchOne(DOTA, fakeSteam(), "NG")) as FetchedPreview).country,
    ).toBe("US");
  });

  it("turns Steam's hundredths into the currency's minor units", async () => {
    // GetItems answers ¥1,400 as 140000, and yen have no minor units.
    expect(await priceOf(HOLLOW_KNIGHT, "JP")).toMatchObject({
      amount: 850,
      originalAmount: 1700,
      currency: "JPY",
    });
  });

  it("asks a country the table leaves out as the fallback", async () => {
    const p = provider(fakeSteam());
    expect(p.countryFor?.("NG")).toBe(STEAM_COUNTRY_CODE);
    expect(p.countryFor?.(undefined)).toBe(STEAM_COUNTRY_CODE);
    expect(p.countryFor?.("RO")).toBe("RO");
    const steam = fakeSteam();
    await fetchOne(PORTAL, steam, "NG");
    expect(steam.getItems[0]?.context["country_code"]).toBe("US");
  });

  it("names the tags heaviest first", async () => {
    const preview = (await fetchOne("steam:app:1145350")) as FetchedPreview;
    expect(preview.providerTags?.slice(0, 3)).toEqual([
      "Action",
      "Roguelike",
      "Roguelite",
    ]);
    expect(preview.providerTags).toHaveLength(20);
  });

  it("builds the image URL from the asset path, hashed or not", async () => {
    const hashed = (await fetchOne("steam:app:1145350")) as FetchedPreview;
    expect(hashed.imageUrl).toBe(
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145350/91ac334a2c137d08968ccc0bc474a02579602100/header.jpg?t=1779901265",
    );
    const plain = (await fetchOne("steam:app:323180")) as FetchedPreview;
    expect(plain.imageUrl).toBe(
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/323180/header.jpg?t=1759273301",
    );
  });

  it("leaves out what Steam doesn't give", async () => {
    const soundtrack = (await fetchOne("steam:app:323180")) as FetchedPreview;
    expect(soundtrack).not.toHaveProperty("description");
    const unreleased = (await fetchOne("steam:app:1650210")) as FetchedPreview;
    expect(unreleased).not.toHaveProperty("rating");
    expect(unreleased).not.toHaveProperty("ratingLabel");
    expect(unreleased).not.toHaveProperty("releaseDate");
  });

  it("cuts an approximate release date to what Steam vouches for", async () => {
    const quarter = (await fetchOne("steam:app:286180")) as FetchedPreview;
    expect(quarter.releaseDate).toBe("2026");
  });

  it("asks for the platforms", async () => {
    const steam = fakeSteam();
    await fetchOne("steam:app:1145350", steam);
    expect(steam.getItems[0]).toMatchObject({
      data_request: { include_platforms: true },
    });
  });

  it("keeps the store facts the wishlist page filters by", async () => {
    const facts = async (appid: number) =>
      ((await fetchOne(`steam:app:${appid}`)) as FetchedPreview).storeFacts;
    // Slay the Spire 2: in Early Access, on every platform, Deck Verified.
    expect(await facts(2868840)).toEqual({
      platforms: ["windows", "mac", "linux"],
      vrOnly: false,
      vrSupported: false,
      deckCompatibility: "verified",
      earlyAccess: true,
      comingSoon: false,
      hasDemo: false,
      productKind: "game",
    });
    // Half-Life: Alyx: VR-only, Windows only, Unsupported on the Deck.
    expect(await facts(546560)).toEqual({
      platforms: ["windows"],
      vrOnly: true,
      vrSupported: true,
      deckCompatibility: "unsupported",
      earlyAccess: false,
      comingSoon: false,
      hasDemo: false,
      productKind: "game",
    });
    // Salticidae Story: coming soon, on Windows and Linux, not yet reviewed for the Deck.
    expect(await facts(286180)).toMatchObject({
      platforms: ["windows", "linux"],
      deckCompatibility: "untested",
      comingSoon: true,
    });
    expect(await facts(1145350)).toMatchObject({
      platforms: ["windows", "mac"],
    });
    expect(await facts(323180)).toMatchObject({ productKind: "soundtrack" });
  });

  it("knows a demo, of an unreleased game too, and optional VR", async () => {
    const facts = async (appid: number) =>
      ((await fetchOne(`steam:app:${appid}`)) as FetchedPreview).storeFacts;
    // MINDWAVE: not released yet, with a demo to play now.
    expect(await facts(2701030)).toMatchObject({
      comingSoon: true,
      hasDemo: true,
      vrSupported: false,
    });
    // Portal: released, with a demo.
    expect(await facts(400)).toMatchObject({
      comingSoon: false,
      hasDemo: true,
    });
    // No Man's Sky: VR is optional.
    expect(await facts(275850)).toMatchObject({
      vrOnly: false,
      vrSupported: true,
      hasDemo: false,
    });
  });

  it("names every kind of product, and any other one as other", async () => {
    const hades = ITEMS.find((item) => item.id === 1145350);
    const kindOf = async (type: number | undefined) => {
      const steam = fakeSteam({
        getItems: () =>
          answer({ response: { store_items: [{ ...hades, type }] } }, 1),
      });
      const preview = (await fetchOne(
        "steam:app:1145350",
        steam,
      )) as FetchedPreview;
      return preview.storeFacts?.productKind;
    };
    expect(await kindOf(4)).toBe("dlc");
    expect(await kindOf(6)).toBe("software");
    expect(await kindOf(3)).toBe("other");
    expect(await kindOf(undefined)).toBeUndefined();
  });

  it("leaves out the platform facts when Steam gives no platforms", async () => {
    const hades = ITEMS.find((item) => item.id === 1145350);
    const steam = fakeSteam({
      getItems: () =>
        answer(
          { response: { store_items: [{ ...hades, platforms: undefined }] } },
          1,
        ),
    });
    const preview = (await fetchOne(
      "steam:app:1145350",
      steam,
    )) as FetchedPreview;
    expect(preview.storeFacts).toEqual({
      earlyAccess: false,
      comingSoon: false,
      hasDemo: false,
      productKind: "game",
    });
  });

  it("fails only the appids Steam doesn't return", async () => {
    const results = await provider(fakeSteam()).fetchMany([
      "steam:app:620",
      "steam:app:99999999",
    ]);
    expect(results.get("steam:app:620")).toMatchObject({ title: "Portal 2" });
    const failure = results.get("steam:app:99999999");
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(UncachedError);
    expect((failure as Error).message).toBe(NOT_ON_STORE);
  });

  it("fails the batch, uncached, when Steam gives no store items", async () => {
    // A refused request, such as one without a country, answers HTTP 200 with an empty response.
    const steam = fakeSteam({
      getItems: () => answer(fixture("get-items-no-country.json"), 8),
    });
    const results = await provider(steam).fetchMany([
      "steam:app:620",
      "steam:app:1145350",
    ]);
    for (const result of results.values()) {
      expect(result).toBeInstanceOf(UncachedError);
    }
    expect(results.size).toBe(2);
  });

  it("fails the batch, uncached, when Steam answers an error", async () => {
    const steam = fakeSteam({
      getItems: () => new Response("Bad Request", { status: 400 }),
    });
    const result = await fetchOne("steam:app:620", steam);
    expect(result).toBeInstanceOf(UncachedError);
    expect((result as Error).message).toContain("400");
  });

  it("caches the tag names under their own key", async () => {
    const steam = fakeSteam();
    const tagCache = new MetadataCache<SteamTagNames>({
      path: ":memory:",
      now: () => NOW,
    });
    const p = provider(steam, { tagCache });
    await p.fetchMany(["steam:app:620"]);
    await p.fetchMany(["steam:app:1145350"]);
    expect(steam.getTagList).toBe(1);
    const cached = tagCache.get(tagNamesKey(STEAM_LANGUAGE));
    expect(cached).toMatchObject({ ok: true, preview: { "19": "Action" } });
  });

  it("fails the batch, and tries the tag names again, when Steam gives none", async () => {
    let tagListUp = false;
    const steam = fakeSteam({
      getTagList: () =>
        tagListUp ? answer(TAG_LIST, 1) : answer({ response: {} }, 1),
    });
    const p = provider(steam);
    expect(
      (await p.fetchMany(["steam:app:620"])).get("steam:app:620"),
    ).toBeInstanceOf(UncachedError);
    tagListUp = true;
    expect(
      (await p.fetchMany(["steam:app:620"])).get("steam:app:620"),
    ).toMatchObject({
      title: "Portal 2",
    });
    expect(steam.getTagList).toBe(2);
  });
});

describe("Steam previews through the endpoint", () => {
  function services(steam: FakeSteam, batchSize: number) {
    return {
      cache: new MetadataCache<FetchedPreview>({
        path: ":memory:",
        now: () => NOW,
      }),
      queues: new ProviderQueues(),
      providers: [provider(steam, { batchSize })],
    };
  }

  it("splits a batch across calls", async () => {
    const steam = fakeSteam();
    const appids = ITEMS.map((item) => item.id);
    const urls = appids.map(
      (id) => `https://store.steampowered.com/app/${id}/`,
    );
    const previews = await lookUpPreviews(urls, services(steam, 5));
    expect(steam.getItems.map((call) => call.ids.length)).toEqual([5, 5, 1]);
    expect(
      steam.getItems.flatMap((call) => call.ids.map((id) => id.appid)),
    ).toEqual(appids);
    expect(previews[urls[0] ?? ""]).toMatchObject({ title: "Portal 2" });
    expect(previews["https://store.steampowered.com/app/99999999/"]).toEqual({
      error: NOT_ON_STORE,
    });
  });

  it("caches Prices per country, so two countries never share one", async () => {
    const steam = fakeSteam();
    const s = services(steam, 4);
    const url = "https://store.steampowered.com/app/620/Portal_2/";
    const ro = (await lookUpPreviews([url], s, "RO"))[url] as FetchedPreview;
    const us = (await lookUpPreviews([url], s, "US"))[url] as FetchedPreview;
    const none = (await lookUpPreviews([url], s))[url] as FetchedPreview;
    expect(ro.price?.currency).toBe("EUR");
    expect(us.price?.currency).toBe("USD");
    // A request without a country is asked as the fallback, and shares its entry.
    expect(none).toEqual(us);
    expect(steam.getItems.map((call) => call.context["country_code"])).toEqual([
      "RO",
      "US",
    ]);
    expect(s.cache.get(countryKey("steam:app:620", "RO"))).toBeDefined();
  });

  it("fetches a preview again once its Price is a day old", async () => {
    let now = NOW;
    const steam = fakeSteam();
    const s = {
      ...services(steam, 4),
      cache: new MetadataCache<FetchedPreview>({
        path: ":memory:",
        now: () => now,
        freshMsOf: previewFreshMs,
      }),
    };
    const url = "https://store.steampowered.com/app/620/Portal_2/";
    await lookUpPreviews([url], s, "RO");
    now += PRICE_MAX_AGE_MS - 1;
    await lookUpPreviews([url], s, "RO");
    expect(steam.getItems).toHaveLength(1);
    now += 1;
    await lookUpPreviews([url], s, "RO");
    expect(steam.getItems).toHaveLength(2);
  });

  it("answers retryLater, and caches nothing, when Steam fails", async () => {
    let up = false;
    const steam = fakeSteam({
      getItems: () =>
        up
          ? answer({ response: { store_items: [ITEMS[0]] } }, 1)
          : new Response("", { status: 503 }),
    });
    const s = services(steam, 4);
    const url = "https://store.steampowered.com/app/620/Portal_2/";
    expect((await lookUpPreviews([url], s))[url]).toMatchObject({
      retryLater: true,
    });
    up = true;
    expect((await lookUpPreviews([url], s))[url]).toMatchObject({
      title: "Portal 2",
    });
  });
});
