import { itemSite, type Item, type Preview } from "@sortpile/core";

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
