import type { Item, ItemContent } from "./types.ts";

const urlPattern = /^https?:\/\//i;

/**
 * Reads text typed or pasted into an add box (§7.4): one Item per line, whitespace trimmed,
 * blank lines skipped. A line that starts with `http://` or `https://` is a Target URL, any other a Plain-text Item.
 */
export function parseLines(text: string): ItemContent[] {
  const contents: ItemContent[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    contents.push(urlPattern.test(line) ? { targetUrl: line } : { text: line });
  }
  return contents;
}

/** The page an Item's preview comes from (§2), or undefined for a Plain-text Item or a mode with no URL yet. */
export function metadataUrl(item: Item): string | undefined {
  switch (item.metadataMode) {
    case "target":
      return item.targetUrl;
    case "catalog":
      return item.catalogEntry?.url ?? item.targetUrl;
    case "custom":
      return item.customMetadataUrl ?? item.targetUrl;
  }
}
