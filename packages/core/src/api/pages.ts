// The messages of the entry point for pages (SPEC §18, ADR 0010): what another program in the same browser asks
// the open app, and what the app answers. The sender may be updated apart from the app, so nothing that comes
// in is trusted, and each message carries the version it is written for.
import { isObject } from "../backup/validate.ts";
import { isKnownCurrency } from "../model/currencies.ts";
import { isUrl } from "../model/item.ts";
import { isCurrencyCode, isMinorAmount } from "../model/price.ts";
import { RATING_SCALE } from "../model/rating.ts";
import {
  itemTypes,
  type Id,
  type ItemType,
  type ManualPreview,
  type Preview,
  type Price,
} from "../model/types.ts";
import { MAX_NAME_LENGTH } from "../ops/helpers.ts";
import type { NewManualPrice } from "../ops/itemOptions.ts";
import type { AddPageOperation, PageDestination } from "../ops/operation.ts";
import type { PageOutcome } from "../ops/pages.ts";
import {
  MAX_DATE_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_PAGE_TYPE_LENGTH,
  MAX_SITE_LENGTH,
  MAX_TITLE_LENGTH,
} from "../page/page.ts";

/** The version of the messages this app speaks. Raise it when a sender of the old one would misread the new. */
export const ENTRY_POINT_VERSION = 1;

/** The most pages one message hands over (default). */
export const MAX_PAGES_PER_MESSAGE = 100;
/** The longest address of a page, in characters (default). */
export const MAX_PAGE_URL_LENGTH = 2048;
/** The longest note, in characters (default). */
export const MAX_PAGE_NOTE_LENGTH = 10_000;
/** The most User tags one page brings (default). */
export const MAX_PAGE_TAGS = 100;
/** The longest User tag, in characters (default). */
export const MAX_PAGE_TAG_LENGTH = 100;
/** The longest id a sender makes, in characters (default): a UUID has 36. */
export const MAX_SENT_ID_LENGTH = 64;

/** A page handed over: an `addPage` operation's fields, and the Pile it is for (§18.3). */
export type HandedPage = Omit<AddPageOperation, "kind" | "pileId"> & {
  /**
   * The Own pile the user picked for this page, or else `DEFAULT_PILE_ID`. Never missing: an app from before the
   * Default Pile refuses that, and puts every page in My pile whatever this names.
   */
  readonly pile: Id;
};

/** What can be asked (§18.2, §18.3, §18.6). */
export type EntryPointQuestion =
  /** Whether the app takes pages yet. */
  | { readonly kind: "hello" }
  | { readonly kind: "boards" }
  /** The Cards that place a URL's Item, or a Duplicate, one per Board. */
  | { readonly kind: "placed"; readonly targetUrl: string }
  | {
      readonly kind: "addPages";
      readonly pages: readonly HandedPage[];
      /** The pages waited, and nobody reads the answer (§18.8): the app says itself what didn't go as asked. */
      readonly waited?: boolean;
    }
  /** Moves a Card to the end of another List of its Board, or to a new one there. */
  | {
      readonly kind: "moveCard";
      readonly cardId: Id;
      readonly destination: PageDestination;
    };

export interface EntryPointRequest {
  readonly sortpile: "request";
  readonly version: number;
  /** Made by the sender, and repeated in the answer. */
  readonly id: string;
  readonly question: EntryPointQuestion;
}

export interface EntryPointBoard {
  readonly id: Id;
  readonly name: string;
  readonly locked: boolean;
  /** In reading order (§3.2). */
  readonly lists: readonly { readonly id: Id; readonly title: string }[];
  /** Its own Default Pile (§4.9). Missing when it follows the main default. */
  readonly defaultPileId?: Id;
}

export interface PlacedPage {
  readonly cardId: Id;
  readonly boardId: Id;
  readonly listId: Id;
  readonly listTitle: string;
}

/** What became of one page. `not-stored` says nothing of the page: the sender keeps it, to hand over again. */
export type PageResult =
  | {
      readonly stored: true;
      readonly outcome: PageOutcome;
      /** Of the List that holds its Card, when it has one there. */
      readonly listTitle?: string;
    }
  | { readonly stored: false; readonly reason: "invalid" | "not-stored" };

/** The answer to each kind of question. */
export interface EntryPointAnswers {
  readonly hello: { readonly ready: boolean };
  readonly boards: {
    /** In the order of the app's menu. */
    readonly boards: readonly EntryPointBoard[];
    readonly userTags: readonly string[];
    /** The Own piles, in the panel's order. Missing from an app from before the Default Pile: My pile alone. */
    readonly piles?: readonly { readonly id: Id; readonly name: string }[];
    /** The main default (§4.9). Missing, or My pile's id, while it is My pile. */
    readonly defaultPileId?: Id;
  };
  readonly placed: { readonly cards: readonly PlacedPage[] };
  /** One result per page, in the order they came. */
  readonly addPages: { readonly pages: readonly PageResult[] };
  readonly moveCard:
    | { readonly moved: true }
    | {
        readonly moved: false;
        /** `gone`: the Card, or a destination on its Board, isn't there. */
        readonly reason: "gone" | "locked" | "not-stored";
      };
}

export type EntryPointAnswer = {
  readonly sortpile: "answer";
  readonly version: number;
  readonly id: string;
} & (
  | {
      readonly ok: true;
      readonly answer: EntryPointAnswers[keyof EntryPointAnswers];
    }
  | { readonly ok: false; readonly reason: "version" | "invalid" }
);

/** Sent once, unasked, when the app begins to take pages. */
export interface EntryPointReady {
  readonly sortpile: "ready";
  readonly version: number;
}

/** A question that was checked. A page that isn't valid is `undefined`, so that it can't hold back the others. */
export type CheckedQuestion =
  | Exclude<EntryPointQuestion, { kind: "addPages" }>
  | {
      readonly kind: "addPages";
      readonly pages: readonly (AddPageOperation | undefined)[];
      readonly waited: boolean;
    };

export type CheckedRequest = { readonly id: string } & (
  | { readonly question: CheckedQuestion }
  | { readonly refused: "version" | "invalid" }
);

/** Reads a message that came in. Undefined for one that isn't a request, which gets no answer. */
export function checkRequest(message: unknown): CheckedRequest | undefined {
  if (!isObject(message) || message["sortpile"] !== "request") return undefined;
  const { id, version, question } = message;
  if (!isText(id, MAX_SENT_ID_LENGTH) || id === "") return undefined;
  if (version !== ENTRY_POINT_VERSION) return { id, refused: "version" };
  const checked = checkQuestion(question);
  return checked === undefined
    ? { id, refused: "invalid" }
    : { id, question: checked };
}

function checkQuestion(value: unknown): CheckedQuestion | undefined {
  if (!isObject(value)) return undefined;
  switch (value["kind"]) {
    case "hello":
      return { kind: "hello" };
    case "boards":
      return { kind: "boards" };
    case "placed": {
      const { targetUrl } = value;
      return isPageUrl(targetUrl) ? { kind: "placed", targetUrl } : undefined;
    }
    case "addPages": {
      const { pages, waited } = value;
      if (
        !Array.isArray(pages) ||
        pages.length > MAX_PAGES_PER_MESSAGE ||
        !(waited === undefined || typeof waited === "boolean")
      )
        return undefined;
      return {
        kind: "addPages",
        pages: pages.map(checkPage),
        waited: waited === true,
      };
    }
    case "moveCard": {
      const { cardId } = value;
      const destination = checkDestination(value["destination"]);
      return isStoredId(cardId) && destination !== undefined
        ? { kind: "moveCard", cardId, destination }
        : undefined;
    }
    default:
      return undefined;
  }
}

/** The operation that adds a page, with only the fields it knows, or undefined when one of them is wrong. */
function checkPage(value: unknown): AddPageOperation | undefined {
  if (!isObject(value)) return undefined;
  const { id, targetUrl, pile, pageType, type, note, userTags } = value;
  if (!isNewId(id) || !isPageUrl(targetUrl) || !isStoredId(pile))
    return undefined;
  if (!(pageType === undefined || isText(pageType, MAX_PAGE_TYPE_LENGTH)))
    return undefined;
  if (!(type === undefined || isItemType(type))) return undefined;
  if (!(note === undefined || isText(note, MAX_PAGE_NOTE_LENGTH)))
    return undefined;
  if (!(userTags === undefined || isTags(userTags))) return undefined;
  const preview = optional(value["preview"], checkPreview);
  const destination = optional(value["destination"], checkDestination);
  const manualPreview = optional(value["manualPreview"], checkManualPreview);
  const manualPrice = optional(value["manualPrice"], checkManualPrice);
  if (
    preview === WRONG ||
    destination === WRONG ||
    manualPreview === WRONG ||
    manualPrice === WRONG
  )
    return undefined;
  return {
    kind: "addPage",
    id,
    targetUrl,
    pileId: pile,
    ...(preview !== undefined && { preview }),
    ...(pageType !== undefined && { pageType }),
    ...(destination !== undefined && { destination }),
    ...(type !== undefined && { type }),
    ...(manualPreview !== undefined && { manualPreview }),
    ...(manualPrice !== undefined && { manualPrice }),
    ...(userTags !== undefined && { userTags }),
    ...(note !== undefined && { note }),
  };
}

/** What a page gave. Fields that only a lookup gives, such as a Price's Store country, are left out. */
function checkPreview(value: unknown): Preview | undefined {
  if (!isObject(value)) return undefined;
  const { title, site, imageUrl, rating, releaseDate, description, fetchedAt } =
    value;
  if (
    !isText(title, MAX_TITLE_LENGTH) ||
    !isText(site, MAX_SITE_LENGTH) ||
    !isTime(fetchedAt) ||
    !(imageUrl === undefined || isImageUrl(imageUrl)) ||
    !(rating === undefined || isRating(rating)) ||
    !(releaseDate === undefined || isText(releaseDate, MAX_DATE_LENGTH)) ||
    !(description === undefined || isText(description, MAX_DESCRIPTION_LENGTH))
  )
    return undefined;
  const price = optional(value["price"], checkPrice);
  if (price === WRONG) return undefined;
  return {
    title,
    site,
    ...(imageUrl !== undefined && { imageUrl }),
    ...(rating !== undefined && { rating }),
    ...(releaseDate !== undefined && { releaseDate }),
    ...(description !== undefined && { description }),
    ...(price !== undefined && { price }),
    fetchedAt,
  };
}

function checkPrice(value: unknown): Price | undefined {
  if (!isObject(value) || !isTime(value["fetchedAt"])) return undefined;
  const amounts = checkAmounts(value);
  return amounts && { ...amounts, fetchedAt: value["fetchedAt"] };
}

function checkManualPrice(value: unknown): NewManualPrice | undefined {
  const amounts = isObject(value) ? checkAmounts(value) : undefined;
  return amounts !== undefined && isKnownCurrency(amounts.currency)
    ? amounts
    : undefined;
}

function checkAmounts(
  value: Record<string, unknown>,
): NewManualPrice | undefined {
  const { amount, currency, originalAmount } = value;
  if (
    !isMinorAmount(amount) ||
    !isCurrencyCode(currency) ||
    !(originalAmount === undefined || isMinorAmount(originalAmount))
  )
    return undefined;
  return {
    amount,
    currency,
    ...(originalAmount !== undefined && { originalAmount }),
  };
}

function checkManualPreview(value: unknown): ManualPreview | undefined {
  if (!isObject(value)) return undefined;
  const { title, imageUrl } = value;
  if (
    !isText(title, MAX_TITLE_LENGTH) ||
    !(imageUrl === undefined || isImageUrl(imageUrl))
  )
    return undefined;
  return { title, ...(imageUrl !== undefined && { imageUrl }) };
}

function checkDestination(value: unknown): PageDestination | undefined {
  if (!isObject(value)) return undefined;
  const { listId, boardId, newListTitle } = value;
  if (isStoredId(listId)) return { listId };
  return isStoredId(boardId) &&
    isText(newListTitle, MAX_NAME_LENGTH) &&
    newListTitle.trim() !== ""
    ? { boardId, newListTitle }
    : undefined;
}

/** What `optional` gives for a field that is there and wrong. */
const WRONG = Symbol("wrong");

function optional<T>(
  value: unknown,
  check: (value: unknown) => T | undefined,
): T | undefined | typeof WRONG {
  return value === undefined ? undefined : (check(value) ?? WRONG);
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

/** An id to look up, so never a name that every object has, such as `constructor`. */
function isStoredId(value: unknown): value is Id {
  return isText(value, MAX_SENT_ID_LENGTH) && value !== "" && !(value in {});
}

/** An id that becomes a new Item's. */
function isNewId(value: unknown): value is Id {
  return isStoredId(value) && /^[\w-]+$/.test(value);
}

function isPageUrl(value: unknown): value is string {
  return isText(value, MAX_PAGE_URL_LENGTH) && isValidUrl(value);
}

function isImageUrl(value: unknown): value is string {
  return isText(value, MAX_IMAGE_URL_LENGTH) && isValidUrl(value);
}

function isValidUrl(value: string): boolean {
  if (!isUrl(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function isItemType(value: unknown): value is ItemType {
  return (itemTypes as readonly unknown[]).includes(value);
}

function isTags(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PAGE_TAGS &&
    // A copy, as `every` skips the holes a sparse array can have.
    [...(value as unknown[])].every((tag) => isText(tag, MAX_PAGE_TAG_LENGTH))
  );
}

function isRating(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= RATING_SCALE;
}

/** A moment after the epoch: 0 marks a preview as never fetched. */
function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
