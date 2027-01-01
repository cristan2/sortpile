import {
  GOODREADS_BOOK_KEY_PREFIX,
  formatCompletionTime,
  formatRuntime,
  imdbIdOfUrl,
  itemSite,
  metadataUrl,
  normalizeUrl,
  SITE_NAMES,
  shownCompletionTime,
  type Item,
  type Preview,
} from "@sortpile/core";
import { completionTimeNote } from "./completionTime.ts";

/** How a preview shows on a Card and a Pile row (§7.2, §7.3). */

/** Most authors named; a book with more names the first and says how many others there are. */
const MAX_NAMED_AUTHORS = 2;

function authorsText(authors: readonly string[]): string {
  return authors.length <= MAX_NAMED_AUTHORS
    ? authors.join(", ")
    : `${authors[0]} and ${authors.length - 1} others`;
}

/** The year that starts an ISO date, or is all there is of it. */
const YEAR = /^\d+/;

/**
 * The site label, a book's authors and year, the rating, and the completion time or a film's runtime, as
 * one run of text, such as "Steam · ★ 93 · 73 h", "Letterboxd · ★ 82 · 2 h 16 min" or
 * "Goodreads · Frank Herbert · 1965 · ★ 87". Empty when there is none. The site is the one the item's title
 * opens (`itemSite`); the rating is its preview's, whatever its source; the completion time is the Item's
 * own (§5.8). An Item with both times shows only the completion time, because two side by side can't be
 * told apart. A no-break space keeps the star with its number.
 */
export function previewFacts(item: Item, preview: Partial<Preview>): string {
  const { authors, rating, releaseDate, runtime } = preview;
  const time = shownCompletionTime(item);
  return [
    itemSite(item),
    authors && authorsText(authors),
    item.type === "book"
      ? releaseDate && YEAR.exec(releaseDate)?.[0]
      : undefined,
    rating === undefined ? undefined : `★\u00a0${rating}`,
    time
      ? formatCompletionTime(time.seconds)
      : // 0 is TMDB's answer that it has none.
        runtime
        ? formatRuntime(runtime)
        : undefined,
  ]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
}

/** What the run of text of `previewFacts` says when pointed at, and to a screen reader. */
export interface FactsNotes {
  /** The rating in the provider's words, and where the completion time comes from. */
  readonly tooltip: string | undefined;
  /** The facts with their notes, only when there is a completion time, whose figure alone says little. */
  readonly label: string | undefined;
}

export function factsNotes(
  item: Item,
  preview: Partial<Preview>,
  facts: string,
): FactsNotes {
  const note = completionTimeNote(item);
  const { ratingLabel } = preview;
  if (note === undefined) return { tooltip: ratingLabel, label: undefined };
  const notes = ratingLabel === undefined ? [note] : [ratingLabel, note];
  return { tooltip: notes.join("\n"), label: [facts, ...notes].join(". ") };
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

/** What a bare Item of an unreadable site says while its catalog lookup still has an answer to wait for (§7.3). */
export const FETCHING_PREVIEW = "Fetching preview…";

/** A site whose pages can't be read (ADR 0004), so an Item of it shows only what its catalog entry gives. */
export interface UnreadableSite {
  readonly name: string;
  /** What a bare Item of it tells the user (§7.3): why it has no preview, and how to get it one. */
  readonly advice: string;
}

const IMDB: UnreadableSite = {
  name: SITE_NAMES.imdb,
  advice:
    "IMDb pages can't be read, so this title is looked up on TMDB, which has no film for this link. It may be a TV series or an episode. Paste the title's TMDB link instead, or set a manual preview.",
};

/** The other unreadable sites, by the start of their pages' keys (§5.2). */
const UNREADABLE_SITES: readonly (readonly [string, UnreadableSite])[] = [
  [
    "letterboxd:",
    {
      name: SITE_NAMES.letterboxd,
      advice:
        "Letterboxd pages can't be read, so this film is looked up on Wikidata, which doesn't know this link. Paste the film's IMDb or TMDB link instead, or set a manual preview.",
    },
  ],
  [
    GOODREADS_BOOK_KEY_PREFIX,
    {
      name: SITE_NAMES.goodreads,
      advice:
        "Goodreads pages can't be read, so this book is looked up on Open Library, which has no match for this link. Paste the book's Open Library link instead, or set a manual preview.",
    },
  ],
];

/**
 * The unreadable site of an Item with nothing to show (§7.3): no preview, no manual preview and no catalog
 * entry. Undefined for any other Item. Items of a Letterboxd or IMDb Source have their row's preview, so in
 * practice only hand-added ones whose link has no match (§5.5.4).
 */
export function bareUnreadableSite(item: Item): UnreadableSite | undefined {
  // The cheap facts first: almost every Item has a preview or no Target URL, and normalizing a URL costs.
  if (
    item.targetUrl === undefined ||
    item.preview !== undefined ||
    item.manualPreview !== undefined ||
    item.catalogEntry !== undefined
  )
    return undefined;
  // IMDb links have no key of their own (§5.2).
  if (imdbIdOfUrl(item.targetUrl) !== undefined) return IMDB;
  const key = normalizeUrl(item.targetUrl);
  return UNREADABLE_SITES.find(([prefix]) => key?.startsWith(prefix))?.[1];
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
