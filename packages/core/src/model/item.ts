import { withoutTrailingSlashes } from "../urls/http.ts";
import { isItadUrl } from "../api/itad.ts";
import { isGenericKey, normalizeUrl } from "../urls/normalize.ts";
import { siteNameOfUrl } from "../urls/sites.ts";
import { imdbIdOfUrl } from "./catalog.ts";
import type { Card, Item, ItemContent, Preview, Price } from "./types.ts";

const urlPattern = /^https?:\/\//i;

/** Whether a string is a Target URL rather than text: it starts with `http://` or `https://` (§7.4). */
export function isUrl(value: string): boolean {
  return urlPattern.test(value);
}

/**
 * Reads text typed or pasted into an add box (§7.4): one Item per line, whitespace trimmed,
 * blank lines skipped. A line that starts with `http://` or `https://` is a Target URL, any other a Plain-text Item.
 */
export function parseLines(text: string): ItemContent[] {
  const contents: ItemContent[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    contents.push(isUrl(line) ? { targetUrl: line } : { text: line });
  }
  return contents;
}

/** The page an Item's preview comes from (§2), or undefined for a Plain-text Item or a mode with no URL yet. */
export function metadataUrl(item: Item): string | undefined {
  if (item.text !== undefined) return undefined;
  switch (item.metadataMode) {
    case "target":
      return item.targetUrl;
    case "catalog":
      return item.catalogEntry?.url ?? item.targetUrl;
    case "custom":
      return item.customMetadataUrl ?? item.targetUrl;
  }
}

/** A URL without its scheme, user info, query and fragment: what shows when there is no preview (§5.1). */
export function hostAndPath(url: string): string {
  const bare = withoutTrailingSlashes(
    url
      .replace(urlPattern, "")
      .replace(/[?#][^]*$/, "")
      .replace(/^[^/]*@/, ""),
  );
  return bare === "" ? url : bare;
}

/** Whether a preview has neither a title nor an image, so there is nothing of it to show (§5.4). */
export function isBlankPreview(preview: Preview): boolean {
  return preview.title.trim() === "" && preview.imageUrl === undefined;
}

/**
 * Whether an Item's captured preview stays whatever is fetched, but for the Price (§18.5): its Metadata URL is
 * its Target URL, and no lookup knows that page better than it describes itself. The pages of a known service
 * (§5.2) and IMDb's title pages, which have no key of their own, are looked up as for a link added by hand.
 */
export function keepsCapturedPreview(item: Item): boolean {
  const { capturedPreview, targetUrl } = item;
  if (
    capturedPreview === undefined ||
    targetUrl === undefined ||
    metadataUrl(item) !== targetUrl
  )
    return false;
  const key = normalizeUrl(targetUrl);
  return (
    key !== undefined &&
    isGenericKey(key) &&
    imdbIdOfUrl(targetUrl) === undefined
  );
}

/**
 * The fetched or captured preview an Item shows, with the Price it shows, by §18.5: everything that shows,
 * sorts, filters or adds up a preview reads it here, never `item.preview`. A captured preview that stays
 * (`keepsCapturedPreview`) shows with the newer of the two Prices, or with the fetched one whatever its age
 * when it is for the Store country (`isItadUrl`); any other shows only while nothing was fetched, or a blank
 * preview. What was typed by hand, which wins over both, isn't in it: see `itemPreview` and `shownPrice`.
 */
export function shownPreview(item: Item): Preview | undefined {
  const { preview, capturedPreview: captured } = item;
  if (captured === undefined) return preview;
  if (!keepsCapturedPreview(item))
    return preview === undefined || isBlankPreview(preview)
      ? captured
      : preview;
  const fetchedPrice = preview?.price;
  const price =
    fetchedPrice !== undefined && isItadUrl(item.targetUrl!)
      ? fetchedPrice
      : newerPrice(fetchedPrice, captured.price);
  return price === undefined || price === captured.price
    ? captured
    : { ...captured, price };
}

function newerPrice(
  fetched: Price | undefined,
  captured: Price | undefined,
): Price | undefined {
  if (fetched === undefined || captured === undefined)
    return fetched ?? captured;
  return captured.fetchedAt > fetched.fetchedAt ? captured : fetched;
}

/**
 * The preview an Item shows (§5.1): field by field, what was typed by hand, else `shownPreview`. A blank
 * title counts as none. A book's row gives its title and authors over the fetched ones (§5.5.5), but
 * under those of a custom Metadata URL, which the user chose.
 */
export function itemPreview(item: Item): Partial<Preview> {
  const { manualPreview, rowTitle } = item;
  const preview = shownPreview(item);
  const custom =
    item.metadataMode === "custom" && item.customMetadataUrl !== undefined;
  const [first, second] = custom ? [preview, rowTitle] : [rowTitle, preview];
  const title = [manualPreview?.title, first?.title, second?.title].find(
    (value) => value !== undefined && value.trim() !== "",
  );
  const authors = first?.authors ?? second?.authors;
  const imageUrl = manualPreview?.imageUrl ?? preview?.imageUrl;
  return {
    ...preview,
    ...(title === undefined ? {} : { title }),
    ...(authors === undefined ? {} : { authors }),
    ...(imageUrl === undefined ? {} : { imageUrl }),
  };
}

/**
 * The site label an Item shows (§7.3): the site its title opens. When the preview comes from another page
 * (catalog or custom mode), that is the Target URL's site, never the preview's, which names the other page.
 * Worked out as it shows, so stored previews keep the site their provider named.
 */
export function itemSite(item: Item): string | undefined {
  const { targetUrl } = item;
  if (targetUrl === undefined || metadataUrl(item) === targetUrl) {
    // A book from a file shows its row's title with no preview, so it names its site too.
    return (
      shownPreview(item)?.site ??
      (item.rowTitle === undefined || targetUrl === undefined
        ? undefined
        : siteNameOfUrl(targetUrl))
    );
  }
  return siteNameOfUrl(targetUrl);
}

/** What an Item is called (§5.1): its preview's title, else its text, else its Target URL's host and path. */
export function itemTitle(item: Item): string {
  const { title } = itemPreview(item);
  if (title !== undefined) return title;
  return item.text ?? hostAndPath(item.targetUrl);
}

/** What a Card is called (§7.3): its title override if set, else its Item's title. */
export function cardTitle(card: Card, item: Item): string {
  return card.titleOverride ?? itemTitle(item);
}
