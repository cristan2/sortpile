import type { Card, Item, ItemContent } from "./types.ts";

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
 * What an Item is called (§5.1): the title of its manual preview, else of its fetched preview, else a
 * Plain-text Item's text or a Target URL's host and path.
 */
export function itemTitle(item: Item): string {
  const preview = item.manualPreview ?? item.preview;
  if (preview !== undefined && preview.title.trim() !== "")
    return preview.title;
  return item.text ?? hostAndPath(item.targetUrl);
}

/** What a Card is called (§7.3): its title override if set, else its Item's title. */
export function cardTitle(card: Card, item: Item): string {
  return card.titleOverride ?? itemTitle(item);
}
