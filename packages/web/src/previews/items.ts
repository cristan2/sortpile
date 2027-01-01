import {
  BOOK_PREVIEW_MAX_AGE_MS,
  GOG_PRODUCT_ID,
  GOG_PRODUCT_KEY_PREFIX,
  GOODREADS_BOOK_KEY_PREFIX,
  hasLookup,
  isBookPreviewUrl,
  imdbIdOfUrl,
  isGogSlugKey,
  lacksRuntime,
  lacksStoreFacts,
  metadataUrl,
  normalizeUrl,
  PRICE_MAX_AGE_MS,
  typeOfPage,
  type ApplyResult,
  type FetchedPreview,
  type Id,
  type Item,
  type ItemType,
  type Preview,
  type State,
} from "@sortpile/core";

import { isShareLinkUrl } from "../share/encryption.ts";

/**
 * Previews kept with their Items (§5.1, §5.3): which Items need one, and how a fetched one is stored.
 * Storing a preview is not an operation (§9.2): it is fetched data, not a change the user made.
 */

/** Starts the key of a Steam app page (§5.2), whose Price depends on the Store country. */
const STEAM_APP_PREFIX = "steam:app:";

/** Starts the key of a Letterboxd page (§5.2), which no provider may fetch (ADR 0004). */
const LETTERBOXD_KEY_PREFIX = "letterboxd:";

/** What decides whether an Item's fetched Price must be fetched again (§5.7.6). */
export interface PriceCheck {
  /** Whether a Pile the Item is in includes prices (core's `pricesIncluded`): only then is its Price kept fresh. */
  readonly included: boolean;
  /** The Store country the previews are asked for now. */
  readonly country: string;
  /** How old a Price may get; `PRICE_MAX_AGE_MS` when missing. */
  readonly maxAge?: number;
}

/**
 * Whether an Item needs its preview fetched: it has a Metadata URL and no preview, or one older than
 * `maxAge` (for a book's at Open Library `BOOK_PREVIEW_MAX_AGE_MS`, as long as the server keeps it, unless it
 * names no authors, as one the generic provider made before Open Library had its own), or one
 * from before a store fact or a film's runtime was kept (`lacksStoreFacts`, `lacksRuntime`), or, when `prices` says its Prices are included, a
 * Price older than the price age or fetched for another Store country, or a preview answered for one
 * (§5.7.6). Never for a Letterboxd page: its preview came with its Source row (§6), and fetching the page
 * would be scraping (ADR 0004). Never for a Goodreads book page or an IMDb title page, for the same reason.
 * Never for a GOG game sold in a pack (`gog:product:`), whose preview is its row's. Never for a Share link, whose
 * key the request would give to the server (§13.2.2). An Item in catalog mode with
 * a TMDB or Open Library entry has that Metadata URL.
 */
export function needsPreview(
  item: Item,
  now: number,
  maxAge: number,
  prices?: PriceCheck,
): boolean {
  const url = metadataUrl(item);
  if (url === undefined || isShareLinkUrl(url)) return false;
  // `boxd.it` and `letterboxd.com` both hold "boxd": a cheap test spares the rest a normalization.
  if (
    url.toLowerCase().includes("boxd") &&
    normalizeUrl(url)?.startsWith(LETTERBOXD_KEY_PREFIX) === true
  )
    return false;
  if (
    url.toLowerCase().includes("goodreads") &&
    normalizeUrl(url)?.startsWith(GOODREADS_BOOK_KEY_PREFIX) === true
  )
    return false;
  // IMDb links have no key of their own (§5.2).
  if (url.toLowerCase().includes("imdb") && imdbIdOfUrl(url) !== undefined)
    return false;
  // A GOG game sold in a pack: no provider handles `gog:product:`, its preview is its row's (§6).
  if (
    url.includes("#product=") &&
    normalizeUrl(url)?.startsWith(GOG_PRODUCT_KEY_PREFIX) === true
  )
    return false;
  if (item.preview === undefined || lacksStoreFacts(item.preview)) return true;
  // The cheap tests first, as above.
  if (
    item.preview.runtime === undefined &&
    url.toLowerCase().includes("themoviedb") &&
    lacksRuntime(item.preview, normalizeUrl(url))
  )
    return true;
  const age = now - item.preview.fetchedAt;
  if (
    age > maxAge &&
    (age > BOOK_PREVIEW_MAX_AGE_MS ||
      item.preview.authors === undefined ||
      !isBookPreviewUrl(url))
  )
    return true;
  if (prices?.included !== true) return false;
  const { price } = item.preview;
  if (
    price !== undefined &&
    now - price.fetchedAt > (prices.maxAge ?? PRICE_MAX_AGE_MS)
  )
    return true;
  // A Price kept after a failed fetch (`withFetchedPreview`) may be for another country than its preview.
  if (price?.country !== undefined && price.country !== prices.country)
    return true;
  const country = item.preview.country ?? price?.country;
  if (country !== undefined) return country !== prices.country;
  // Fetched before the country was kept: a Steam game with no Price may have one in this country.
  return (
    price === undefined &&
    normalizeUrl(url)?.startsWith(STEAM_APP_PREFIX) === true
  );
}

/**
 * The Items an applied operation added, or gave another Metadata URL: they may need a preview (an edit
 * of the Metadata URL drops the old one).
 */
export function itemsWithNewMetadataUrl(result: ApplyResult): Id[] {
  const items = result.state.items;
  return Object.entries(result.inverse.patch.items ?? {})
    .filter(([id, old]) => {
      const item = items[id];
      return (
        item !== undefined &&
        (old === null || metadataUrl(old) !== metadataUrl(item))
      );
    })
    .map(([id]) => id);
}

/**
 * The Item with a fetched preview, whose `providerTags` move to the Item (§5.3). When the preview
 * says its Price couldn't be fetched (`priceFailed`), or gives none to an Item that `keepsMissingPrice`,
 * the Item keeps the Price it had. An Item with no Type takes the Type its page's JSON-LD type gives,
 * through core's table and then `mappings` (§5.5.1); a Type already set is never changed. A page type in
 * neither stays on the Item as `pageType`, for the "Type?" chip.
 */
export function withFetchedPreview(
  item: Item,
  fetched: FetchedPreview,
  mappings: Readonly<Record<string, ItemType>> = {},
): Item {
  const {
    providerTags = [],
    pageType,
    priceFailed,
    gogProductId,
    ...fetchedPreview
  } = fetched;
  const { pageType: _old, ...withoutPageType } = item;
  void _old;
  const rest = withGogProductId(withoutPageType as Item, gogProductId);
  // A Price the page couldn't update stays, with its own date and country, so it shows as one it
  // couldn't update (§5.7.6).
  const oldPrice = item.preview?.price;
  const preview: Preview =
    (priceFailed === true || keepsMissingPrice(item)) &&
    fetchedPreview.price === undefined &&
    oldPrice !== undefined
      ? { ...fetchedPreview, price: oldPrice }
      : fetchedPreview;
  const stored = { ...rest, preview, providerTags };
  if (
    item.type !== undefined ||
    pageType === undefined ||
    item.text !== undefined
  )
    return stored;
  const type = typeOfPage(pageType, mappings);
  return type === undefined ? { ...stored, pageType } : { ...stored, type };
}

/**
 * Whether an Item keeps its Price when its page is fetched and gives none (§18.5), as one added from a
 * page does: the server may have been given a sign-in page. Nothing marks such an Item, so this goes by the
 * manual preview every one of them has, and by no Source having delivered it. A link added by hand and then
 * given a manual preview does the same.
 */
function keepsMissingPrice(item: Item): boolean {
  return (
    item.manualPreview !== undefined &&
    item.originalSourceId === undefined &&
    item.targetUrl !== undefined &&
    metadataUrl(item) === item.targetUrl &&
    !hasLookup(item.targetUrl)
  );
}

/**
 * The Item with a GOG page's product id as its `catalogQuery` (§5.5.4), when its Target URL is that GOG
 * game page and it has no `catalogQuery` yet: a GOG link added by hand. A GOG Source's row gave its own.
 */
function withGogProductId(item: Item, gogProductId: string | undefined): Item {
  if (
    gogProductId === undefined ||
    !GOG_PRODUCT_ID.test(gogProductId) ||
    item.catalogQuery !== undefined ||
    item.targetUrl === undefined ||
    !isGogSlugKey(normalizeUrl(item.targetUrl) ?? "")
  )
    return item;
  return { ...item, catalogQuery: { gogProductId } };
}

/**
 * The Items that take a fetched preview, by Metadata URL, with it stored on them. Every Item with that
 * Metadata URL takes it. An Item that holds a preview fetched later keeps it.
 */
export function itemsWithPreviews(
  state: State,
  previews: ReadonlyMap<string, FetchedPreview>,
): Record<Id, Item> {
  const changed: Record<Id, Item> = {};
  for (const item of Object.values(state.items)) {
    const url = metadataUrl(item);
    const fetched = url === undefined ? undefined : previews.get(url);
    if (fetched === undefined) continue;
    if (
      item.preview !== undefined &&
      item.preview.fetchedAt > fetched.fetchedAt
    )
      continue;
    changed[item.id] = withFetchedPreview(
      item,
      fetched,
      state.settings.typeMappings,
    );
  }
  return changed;
}

/**
 * After an undo or a redo, which puts whole records back (§9), the Items among `itemIds` that had a newer
 * preview before it, with that preview carried over: a preview isn't something the user did, so undo
 * doesn't take it away. Only while the Metadata URL is the same, for the preview belongs to it.
 */
export function carriedPreviews(
  before: State,
  after: State,
  itemIds: Iterable<Id>,
): Record<Id, Item> {
  const carried: Record<Id, Item> = {};
  for (const id of itemIds) {
    const old = before.items[id];
    const current = after.items[id];
    if (old?.preview === undefined || current === undefined) continue;
    if (metadataUrl(old) !== metadataUrl(current)) continue;
    if (
      current.preview !== undefined &&
      current.preview.fetchedAt >= old.preview.fetchedAt
    )
      continue;
    carried[id] = {
      ...current,
      preview: old.preview,
      providerTags: old.providerTags,
    };
  }
  return carried;
}
