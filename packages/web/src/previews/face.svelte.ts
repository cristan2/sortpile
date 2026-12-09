import type { Preview } from "@sortpile/core";

/** How a preview shows on a Card and a Pile row (§7.2, §7.3). */

/** The site label and the rating, as one run of text, such as "Steam · ★ 93". Empty when there is neither. */
export function previewFacts(preview: Partial<Preview>): string {
  return [
    preview.site,
    preview.rating === undefined ? undefined : `★ ${preview.rating}`,
  ]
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
