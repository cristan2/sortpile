import { itemSite, metadataUrl, type Item, type Preview } from "@sortpile/core";

/** How a preview shows on a Card and a Pile row (§7.2, §7.3). */

/**
 * The site label and the rating, as one run of text, such as "Steam · ★ 93". Empty when there is neither.
 * The site is the one the item's title opens (`itemSite`); the rating is its preview's, whatever its source.
 */
export function previewFacts(item: Item, preview: Partial<Preview>): string {
  const { rating } = preview;
  return [itemSite(item), rating === undefined ? undefined : `★ ${rating}`]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
}

/**
 * A preview's image that removes itself when it fails to load. `url` is read again whenever it is
 * asked for, so a new image URL is tried even after an old one broke.
 */
export class PreviewImage {
  readonly #url: () => string | undefined;
  #broken: string | undefined = $state();

  constructor(url: () => string | undefined) {
    this.#url = url;
  }

  /** The image to show, or undefined when there is none or it broke. */
  get url(): string | undefined {
    const url = this.#url();
    return url === this.#broken ? undefined : url;
  }

  /** For an `<img>`'s `onerror`. */
  readonly onerror = (): void => {
    this.#broken = this.#url();
  };

  /** For a background image's `watchImage`, which names the URL that broke. */
  readonly onbroken = (url: string): void => {
    this.#broken = url;
  };
}

/** What the "no preview" mark says when the page gave a preview with no title and no image. */
export const EMPTY_PREVIEW_REASON =
  "The page gave no title or image. Set a manual preview or a custom Metadata URL.";

/**
 * Why an Item shows no preview (§5.4), for the "no preview" mark: the server's error for its Metadata URL,
 * or that its preview has neither a title nor an image. Undefined when the Item has a preview, is still
 * waiting for one (no answer yet), is a Plain-text Item, or has a manual preview. `errors` is what the
 * server answered with an error this session, by Metadata URL.
 */
export function noPreviewReason(
  item: Item,
  errors: ReadonlyMap<string, string>,
): string | undefined {
  if (item.text !== undefined || item.manualPreview !== undefined)
    return undefined;
  const { preview } = item;
  if (preview === undefined) {
    const url = metadataUrl(item);
    return url === undefined ? undefined : errors.get(url);
  }
  return preview.title.trim() === "" && preview.imageUrl === undefined
    ? EMPTY_PREVIEW_REASON
    : undefined;
}
