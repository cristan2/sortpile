import {
  itemSite,
  metadataUrl,
  normalizeUrl,
  type Item,
  type Preview,
} from "@sortpile/core";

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
 * waiting for one (no answer yet), is a Plain-text Item, or has a manual preview. `store.previewErrors` is
 * what the server answered with an error this session, by Metadata URL. It is read only for an Item with no
 * preview, so that a new error doesn't make every other Card work out its face again (§14.1).
 */
export function noPreviewReason(
  item: Item,
  store: { readonly previewErrors: ReadonlyMap<string, string> },
): string | undefined {
  if (item.text !== undefined || item.manualPreview !== undefined)
    return undefined;
  const { preview } = item;
  if (preview === undefined) {
    const url = metadataUrl(item);
    return url === undefined ? undefined : store.previewErrors.get(url);
  }
  return preview.title.trim() === "" && preview.imageUrl === undefined
    ? EMPTY_PREVIEW_REASON
    : undefined;
}

/** What a bare Letterboxd Item says while its catalog lookup still has an answer to wait for (§7.3). */
export const FETCHING_PREVIEW = "Fetching preview…";

/** What a bare Letterboxd Item tells the user (§7.3): its page can't be read (ADR 0004) and its film has no TMDB match, so how to get the film in. */
export const LETTERBOXD_ADVICE =
  "Letterboxd pages can't be read, so this film is looked up on Wikidata, which doesn't know this link. Paste the film's IMDb or TMDB link instead, or set a manual preview.";

/**
 * Whether an Item is a Letterboxd page with nothing to show (§7.3): no preview, no manual preview and no
 * catalog entry. Items of a Letterboxd Source always have their row's preview, so in practice only
 * hand-added ones that Wikidata has no TMDB id for (§5.5.4).
 */
export function isBareLetterboxd(item: Item): boolean {
  // The cheap facts first: almost every Item has a preview or no Target URL, and normalizing a URL costs.
  if (
    item.targetUrl === undefined ||
    item.preview !== undefined ||
    item.manualPreview !== undefined ||
    item.catalogEntry !== undefined
  )
    return false;
  return normalizeUrl(item.targetUrl)?.startsWith("letterboxd:") === true;
}

/**
 * Whether an Item gets the "Type?" chip (§5.5.1): a Target URL whose page gave a JSON-LD type, and no Type
 * yet.
 */
export function hasUnknownPageType(item: Item): boolean {
  return (
    item.targetUrl !== undefined &&
    item.type === undefined &&
    item.pageType !== undefined
  );
}
