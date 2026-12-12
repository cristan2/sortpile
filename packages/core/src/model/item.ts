import { siteNameOfUrl } from "../urls/sites.ts";
import type { Card, Item, ItemContent, Preview } from "./types.ts";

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
  const bare = url
    .replace(urlPattern, "")
    .replace(/[?#].*$/, "")
    .replace(/^[^/]*@/, "")
    .replace(/\/+$/, "");
  return bare === "" ? url : bare;
}

/**
 * The preview an Item shows (§5.1): field by field, what was typed by hand, else what was fetched. A blank
 * manual title counts as none.
 */
export function itemPreview(item: Item): Partial<Preview> {
  const { preview, manualPreview } = item;
  const title = [manualPreview?.title, preview?.title].find(
    (value) => value !== undefined && value.trim() !== "",
  );
  const imageUrl = manualPreview?.imageUrl ?? preview?.imageUrl;
  return {
    ...preview,
    ...(title === undefined ? {} : { title }),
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
    return item.preview?.site;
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
