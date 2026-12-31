// The store pages whose Price comes from IsThereAnyDeal (SPEC §5.3), shared by the web app and the server.

import { normalizeUrl } from "../urls/normalize.ts";

/** IsThereAnyDeal's shop ids (`/service/shops/v1`). */
export const ITAD_SHOPS = { humble: 37, fanatical: 6 } as const;

/**
 * The keys (§5.2) of the game pages IsThereAnyDeal has a Price for, with the shop that sells them: a Humble store page
 * (`humblebundle.com/store/<slug>`) or a Fanatical game page (`fanatical.com/<language>/game/<slug>`).
 * Bundles and every other page of the two stores stay with the generic provider.
 */
const STORE_PAGES: readonly (readonly [RegExp, number])[] = [
  // `store/search` is the store's search page, not a game's.
  [
    /^url:humblebundle\.com\/store\/(?!search(?:\?|$))[^/?]+(\?.*)?$/,
    ITAD_SHOPS.humble,
  ],
  [
    /^url:fanatical\.com\/[a-z]{2}(-[a-z]{2})?\/game\/[^/?]+(\?.*)?$/,
    ITAD_SHOPS.fanatical,
  ],
];

/** The shop that sells the game of `key`, or undefined when the key isn't one of its game pages. */
export function itadShopOf(key: string): number | undefined {
  return STORE_PAGES.find(([page]) => page.test(key))?.[1];
}

/** Whether a URL is one of those game pages, whose Price depends on the Store country (§5.7.3). */
export function isItadUrl(url: string): boolean {
  const key = normalizeUrl(url);
  return key !== undefined && itadShopOf(key) !== undefined;
}
