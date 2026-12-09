import { describe, expect, it } from "vitest";
import { STEAM_ID_KEY } from "./steamProfile.ts";
import { createSteamWishlistAdapter, wishlistRows } from "./steamWishlist.ts";

/** An invented steamID64. */
const STEAM_ID = "76500000000000001";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A fake sortpile server that answers every request with `response` and records the URLs. */
function fakeServer(response: () => Response) {
  const urls: string[] = [];
  const fetchFn: typeof fetch = (input) => {
    urls.push(String(input));
    return Promise.resolve(response());
  };
  return { fetch: fetchFn, urls };
}

describe("wishlistRows", () => {
  it("ranks store pages by priority, unranked last oldest first", () => {
    const rows = wishlistRows({
      items: [
        { appid: 620, priority: 2, addedAt: 1_600_000_000_000 },
        { appid: 413150, priority: 0, addedAt: 1_610_000_000_000 },
        { appid: 1145350, priority: 1, addedAt: 1_720_000_000_000 },
        { appid: 99999999, priority: 0, addedAt: 1_600_000_000_001 },
        { appid: 1145360, priority: 3 },
      ],
    });
    expect(rows).toEqual([
      {
        targetUrl: "https://store.steampowered.com/app/1145350/",
        rank: 1,
        addedToSourceAt: 1_720_000_000_000,
      },
      {
        targetUrl: "https://store.steampowered.com/app/620/",
        rank: 2,
        addedToSourceAt: 1_600_000_000_000,
      },
      { targetUrl: "https://store.steampowered.com/app/1145360/", rank: 3 },
      {
        targetUrl: "https://store.steampowered.com/app/99999999/",
        rank: 4,
        addedToSourceAt: 1_600_000_000_001,
      },
      {
        targetUrl: "https://store.steampowered.com/app/413150/",
        rank: 5,
        addedToSourceAt: 1_610_000_000_000,
      },
    ]);
  });
});

describe("steam-wishlist adapter", () => {
  it("delivers games", () => {
    expect(createSteamWishlistAdapter().itemType).toBe("game");
  });

  it("suggests a name after the steamID64 only once it is one", () => {
    const adapter = createSteamWishlistAdapter();
    expect(adapter.defaultName({})).toBe("Steam wishlist");
    expect(adapter.defaultName({ [STEAM_ID_KEY]: "example-player" })).toBe(
      "Steam wishlist",
    );
    expect(adapter.defaultName({ [STEAM_ID_KEY]: STEAM_ID })).toBe(
      `Steam wishlist: ${STEAM_ID}`,
    );
  });

  it("stores the resolved steamID64 and names the Source after the persona", async () => {
    const server = fakeServer(() =>
      json({ steamId: STEAM_ID, personaName: "Example Player" }),
    );
    const adapter = createSteamWishlistAdapter(server.fetch);
    const resolved = await adapter.resolve?.({
      [STEAM_ID_KEY]: "https://steamcommunity.com/id/example-player/",
    });
    expect(resolved).toEqual({
      config: { [STEAM_ID_KEY]: STEAM_ID },
      name: "Steam wishlist: Example Player",
    });
    expect(server.urls).toEqual([
      "/api/steam/resolve?profile=https%3A%2F%2Fsteamcommunity.com%2Fid%2Fexample-player%2F",
    ]);
  });

  it("names the Source after the steamID64 without a persona name", async () => {
    const adapter = createSteamWishlistAdapter(
      fakeServer(() => json({ steamId: STEAM_ID })).fetch,
    );
    expect((await adapter.resolve?.({ [STEAM_ID_KEY]: STEAM_ID }))?.name).toBe(
      `Steam wishlist: ${STEAM_ID}`,
    );
  });

  it("fetches the wishlist as rows", async () => {
    const server = fakeServer(() =>
      json({ items: [{ appid: 620, priority: 1 }] }),
    );
    const adapter = createSteamWishlistAdapter(server.fetch);
    expect(await adapter.fetch({ [STEAM_ID_KEY]: STEAM_ID })).toEqual([
      { targetUrl: "https://store.steampowered.com/app/620/", rank: 1 },
    ]);
    expect(server.urls).toEqual([`/api/steam/wishlist?steamId=${STEAM_ID}`]);
  });

  it("fails with the server's message, such as a private wishlist's", async () => {
    const adapter = createSteamWishlistAdapter(
      fakeServer(() =>
        json(
          {
            error:
              "Steam shows no games on this wishlist: it is private or empty.",
          },
          404,
        ),
      ).fetch,
    );
    await expect(adapter.fetch({ [STEAM_ID_KEY]: STEAM_ID })).rejects.toThrow(
      "it is private or empty",
    );
  });

  it("says when the server doesn't answer, or answers without JSON", async () => {
    const offline = createSteamWishlistAdapter(() =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    await expect(offline.fetch({ [STEAM_ID_KEY]: STEAM_ID })).rejects.toThrow(
      "didn't answer",
    );
    const broken = createSteamWishlistAdapter(
      fakeServer(() => new Response("<html>", { status: 502 })).fetch,
    );
    await expect(broken.fetch({ [STEAM_ID_KEY]: STEAM_ID })).rejects.toThrow(
      "HTTP 502",
    );
  });
});
