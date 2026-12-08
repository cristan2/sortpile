import { describe, expect, it } from "vitest";
import {
  steamAppUrl,
  wishlistOrder,
  type SteamWishlistEntry,
} from "./steam.ts";

describe("wishlistOrder", () => {
  it("ranks by priority, then the unranked games oldest first", () => {
    const items: SteamWishlistEntry[] = [
      { appid: 620, priority: 2, addedAt: 1 },
      { appid: 10, priority: 0, addedAt: 300 },
      { appid: 1145350, priority: 1, addedAt: 5 },
      { appid: 20, priority: 0, addedAt: 100 },
      { appid: 1145360, priority: 3, addedAt: 2 },
      { appid: 30, priority: 0 },
    ];
    expect(wishlistOrder(items).map((item) => item.appid)).toEqual([
      1145350, 620, 1145360, 20, 10, 30,
    ]);
  });

  it("keeps Steam's order on ties and doesn't change its input", () => {
    const items: SteamWishlistEntry[] = [
      { appid: 2, priority: 1 },
      { appid: 1, priority: 1 },
    ];
    expect(wishlistOrder(items).map((item) => item.appid)).toEqual([2, 1]);
    expect(items[0]?.appid).toBe(2);
  });
});

describe("steamAppUrl", () => {
  it("is the store page", () => {
    expect(steamAppUrl(620)).toBe("https://store.steampowered.com/app/620/");
  });
});
