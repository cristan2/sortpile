/**
 * The domain model of SPEC §2: plain, serializable data shared by `web` and `server`.
 * Fields that later steps fill (`catalogEntry`, `providerTags`, `filter`, …) are already here,
 * so later steps add behaviour, not fields.
 */

import type { CardColor } from "./card-color.ts";

/** A record id: a nanoid-style string generated on the client. */
export type Id = string;

/** Milliseconds since the Unix epoch. */
export type Timestamp = number;

/** What every stored entity carries. */
export interface Entity {
  readonly id: Id;
  readonly createdAt: Timestamp;
  readonly updatedAt: Timestamp;
}

/**
 * The yes-or-no facts an Item can be filtered by (§10.2), in the order they show. On sale comes from the
 * Price it shows, the rest from its store facts.
 */
export const filterFields = [
  "released",
  "hasDemo",
  "earlyAccess",
  "vrSupported",
  "vrOnly",
  "onSale",
] as const;
export type FilterField = (typeof filterFields)[number];

/** What an active field does: show only the Items known to have it, or hide the Items known to have it. */
export const filterChoices = ["include", "exclude"] as const;
export type FilterChoice = (typeof filterChoices)[number];

/**
 * What a Pile or a Board, and later a List, hides by facts about its Items (§10): its active fields, the
 * others being Off. `null` when none is active, never an empty object: `withFilterChoice` keeps it so.
 */
export type Filter =
  | {
      readonly [F in FilterField]?: FilterChoice;
    }
  | null;

export type SortDirection = "asc" | "desc";

/** The sort of a Pile (§10.4): `null` is the Initial order. More fields, and sorts for Boards and Lists, are still to come. */
export type Sort = {
  readonly field: "title";
  readonly direction: SortDirection;
} | null;

/**
 * A vertical slot on a Board that holds one or more Lists, top to bottom (§3.2, §7.1). It is part of its
 * Board's record, not a record of its own: it has no data beyond its Lists. Never empty. Its id is unique
 * across all Boards, so what this device keeps per Column (its width) can be keyed by it alone.
 */
export interface Column {
  readonly id: Id;
  /** Its Lists, top to bottom. */
  readonly listIds: readonly Id[];
}

export interface Board extends Entity {
  readonly name: string;
  /** The Columns in their Initial order, left to right. `boardListIds` gives the Lists in reading order. */
  readonly columns: readonly Column[];
  readonly compact: boolean;
  /** Simple view (§7.3): its Cards are lines of text. Never together with `compact`, missing otherwise. */
  readonly simple?: true;
  /** Show/Hide prices (§5.7.7): false hides every Price on the Board and in the Piles panel while it is active. */
  readonly showPrices: boolean;
  /** Locked against changes to its name, Lists and Cards (§3.6), missing otherwise. */
  readonly locked?: true;
  /**
   * The Piles the Piles panel leaves out while this Board is open (§7.2), by Pile id, each
   * once. Missing when it shows them all. The hidden ones, so that a new Pile shows.
   */
  readonly hiddenPileIds?: readonly Id[];
  /** The Own pile that takes what is added on this Board (§4.9). Missing: the main default. `defaultPileId` reads it. */
  readonly defaultPileId?: Id;
  /** The Board colour (§7.7), with a List colour's values, missing for none. */
  readonly color?: CardColor;
  /** Hides Cards in every List (§10.3). */
  readonly filter: Filter;
  readonly sort: Sort;
}

export interface List extends Entity {
  readonly boardId: Id;
  readonly title: string;
  /** The List colour (§7.7), with a Card colour's values, missing for none. */
  readonly color?: CardColor;
  /** The Cards by Rank on list. */
  readonly cardIds: readonly Id[];
  /** Always `null` until Lists have filters (§10.3). */
  readonly filter: Filter;
  readonly sort: Sort;
}

export interface Card extends Entity {
  readonly listId: Id;
  readonly itemId: Id;
  /** Applies to this Board only. */
  readonly titleOverride?: string;
  /** Applies to this Board only. */
  readonly note?: string;
  /** The Card colour (§7.7), missing for none. Applies to this Board only. */
  readonly color?: CardColor;
  /** Checked (§7.8), missing otherwise. Applies to this Board only. */
  readonly checked?: true;
}

/** The Types of §5.5. */
export const itemTypes = ["game", "film", "book", "product", "other"] as const;
export type ItemType = (typeof itemTypes)[number];

/** The Catalogs of §5.5. */
export const catalogs = ["igdb", "tmdb", "openlibrary"] as const;
export type Catalog = (typeof catalogs)[number];

/** Where an Item's preview comes from (§5.4): its Target URL, its catalog entry's URL, or `customMetadataUrl`. */
export const metadataModes = ["target", "catalog", "custom"] as const;
export type MetadataMode = (typeof metadataModes)[number];

/** What a page asks for an Item (§5.7.1). */
export interface Price {
  /** In whole minor units of `currency`: 3599 is 35.99. */
  readonly amount: number;
  /** An ISO 4217 code. */
  readonly currency: string;
  /** What it cost before a discount, in the same units. */
  readonly originalAmount?: number;
  readonly fetchedAt: Timestamp;
  /**
   * The Store country it was fetched for (§5.7.3), set only by a store whose Prices depend on the
   * country (Steam, ITAD, GOG), so a Price for another country is fetched again.
   */
  readonly country?: string;
}

/** The platforms a store sells a game for: `linux` is Steam's "SteamOS + Linux". */
export const storePlatforms = ["windows", "mac", "linux"] as const;
export type StorePlatform = (typeof storePlatforms)[number];

/**
 * How well a game runs on the Steam Deck, by Valve's review: `untested` is Steam's "Unknown", a game
 * Valve hasn't reviewed, which is a store fact, unlike a preview without the field.
 */
export const deckCompatibilities = [
  "verified",
  "playable",
  "unsupported",
  "untested",
] as const;
export type DeckCompatibility = (typeof deckCompatibilities)[number];

/** What a store sells under a page: never the Item's Type, which says what the Item is (GLOSSARY). */
export const productKinds = [
  "game",
  "dlc",
  "software",
  "soundtrack",
  "other",
] as const;
export type ProductKind = (typeof productKinds)[number];

/**
 * What a store says about the game it sells, for filtering (§10.1). Each field is missing when the
 * store didn't say, which means unknown, never false. Set only by the Steam provider (§5.3).
 */
export interface StoreFacts {
  /** The platforms it is sold for; empty when the store names none. */
  readonly platforms?: readonly StorePlatform[];
  readonly deckCompatibility?: DeckCompatibility;
  /** Playable only with a VR headset. */
  readonly vrOnly?: boolean;
  /** Playable with a VR headset, whether or not it needs one: true of a VR-only game too. */
  readonly vrSupported?: boolean;
  /** Whether the store offers a demo of it. */
  readonly hasDemo?: boolean;
  readonly earlyAccess?: boolean;
  /** Not released yet. */
  readonly comingSoon?: boolean;
  readonly productKind?: ProductKind;
}

/** A preview as last fetched from the Metadata URL (§5.1, §5.3). */
export interface Preview {
  readonly title: string;
  readonly site: string;
  /** A book's authors, in the provider's order. Missing for anything else. */
  readonly authors?: readonly string[];
  readonly imageUrl?: string;
  /** 0 to 100. */
  readonly rating?: number;
  /** The rating in the provider's words, such as Steam's "Very Positive". */
  readonly ratingLabel?: string;
  /** An ISO date, or only a year, as for a book. */
  readonly releaseDate?: string;
  /**
   * A film's runtime in whole minutes, 0 when TMDB has none. Missing for providers other than TMDB, and for
   * TMDB previews fetched before it was kept.
   */
  readonly runtime?: number;
  readonly description?: string;
  readonly price?: Price;
  /**
   * The Store country a provider that prices by country (Steam, ITAD, GOG) answered for, with or without a Price
   * (§5.7.3). Missing for other providers and for previews fetched before it was kept.
   */
  readonly country?: string;
  /** Missing for providers other than Steam, and for Steam previews fetched before they were kept. */
  readonly storeFacts?: StoreFacts;
  readonly fetchedAt: Timestamp;
}

/** A title and image typed by hand, or taken from the page an Item was added from (§18.5). It wins over `preview` (§5.4). */
export interface ManualPreview {
  readonly title: string;
  readonly imageUrl?: string;
}

/**
 * A book's title and authors as its Source row gave them. They show over the preview's (§5.5.5): a work's
 * title at Open Library is often in the original language.
 */
export interface RowTitle {
  readonly title: string;
  readonly authors?: readonly string[];
}

/** A film's title and year, as a Source row gave them: what looks up its catalog entry (§5.5.4). */
export interface TitleYearQuery {
  readonly title: string;
  readonly year: number;
}

/**
 * A GOG game's product id, as its Source row or its page gave it: what looks up its IGDB catalog entry
 * (§5.5.4). A string of digits.
 */
export interface GogProductQuery {
  readonly gogProductId: string;
}

/**
 * A book's ISBN, as an ISBN-13 (`isbn13Of`), and its Goodreads book id when known, which is asked for only
 * when the ISBN gives no match (§5.5.4).
 */
export interface IsbnQuery {
  readonly isbn: string;
  readonly goodreadsId?: string;
}

/** A Goodreads book id, the number in `goodreads.com/book/show/<id>`: an edition's (§5.5.4). */
export interface GoodreadsQuery {
  readonly goodreadsId: string;
  readonly isbn?: never;
}

/**
 * What an Item keeps to look its catalog entry up with: a film's title and year, a GOG product id, or a
 * book's ISBN, Goodreads book id or both.
 */
export type ItemCatalogQuery =
  TitleYearQuery | GogProductQuery | IsbnQuery | GoodreadsQuery;

export interface CatalogEntry {
  readonly catalog: Catalog;
  readonly id: string;
  readonly url: string;
}

/**
 * How long a game takes to complete, in seconds, as IGDB's users submitted it (§5.8). Any of the three may be
 * missing.
 */
export interface CompletionTimes {
  /** Finishing the game without much else. */
  readonly hastily?: number;
  /** Finishing it at a normal pace, with some extras. */
  readonly normally?: number;
  /** Completing it fully. */
  readonly completely?: number;
  /** How many submissions they come from. */
  readonly count?: number;
}

/** The completion times fetched for an Item. With none of the three, IGDB had none when asked. */
export interface FetchedCompletionTimes extends CompletionTimes {
  /** The IGDB game they are of: the `id` of the catalog entry they were asked with. */
  readonly gameId: string;
  readonly fetchedAt: Timestamp;
}

/** One per Source that currently delivers the Item. */
export interface Origin {
  readonly sourceId: Id;
  readonly sourceRank?: number;
  readonly receivedIndex: number;
  readonly addedToSourceAt?: Timestamp;
  /**
   * The user's own rating of the Item at this Source (a Letterboxd star rating), 0 to 100 like the
   * preview's `rating`, in steps of `OWN_RATING_PER_HALF_STAR`. Missing means unrated, never 0.
   */
  readonly ownRating?: number;
  /** When the user gave `ownRating`, as the Source says: which of two disagreeing readings is newer. */
  readonly ownRatedAt?: Timestamp;
  /** Whether the user liked the Item at this Source (a Letterboxd like). Missing means not liked. */
  readonly liked?: true;
  /**
   * The User tags this Source delivered (a Letterboxd diary entry's Tags), as it last delivered them:
   * the Source's data, replaced by each refresh and not editable in sortpile (§4.3). Missing when none.
   */
  readonly userTags?: readonly string[];
}

interface ItemFields extends Entity {
  readonly metadataMode: MetadataMode;
  /** The Metadata URL when `metadataMode` is `custom`. */
  readonly customMetadataUrl?: string;
  readonly type?: ItemType;
  /**
   * The JSON-LD type of its page, kept while the Item has no Type and the type is in neither core's table
   * nor `Settings.typeMappings`: it shows the "Type?" chip (§5.5.1).
   */
  readonly pageType?: string;
  readonly preview?: Preview;
  readonly manualPreview?: ManualPreview;
  /** A Price typed by hand (§5.7.4), its `fetchedAt` when it was typed. It wins over `preview.price`, which stays. */
  readonly manualPrice?: Price;
  readonly catalogEntry?: CatalogEntry;
  /** Its game's completion times (§5.8), apart from `preview`, which is usually its store's and not IGDB's. */
  readonly completionTimes?: FetchedCompletionTimes;
  /** A completion time typed by hand (§5.8), in seconds. It wins over `completionTimes`, which stay. */
  readonly manualCompletionTime?: number;
  /**
   * What its Source row gave, or a GOG page, to look up its catalog entry with (§5.5.4): a film's title
   * and year, a GOG game's product id, or a book's ISBN and Goodreads book id.
   */
  readonly catalogQuery?: ItemCatalogQuery;
  /** Kept apart from `preview`, which goes when a catalog entry moves the Metadata URL. */
  readonly rowTitle?: RowTitle;
  readonly providerTags: readonly string[];
  /** The User tags the user gave the Item in sortpile; its Sources' are on its `origins` (§4.3). */
  readonly userTags: readonly string[];
  readonly origins: readonly Origin[];
  /** The first Source that delivered the Item, kept when it becomes an Orphan. */
  readonly originalSourceId?: Id;
  /**
   * The Own pile that holds the Item: `MY_PILE_ID`, or the id of an `OwnPile`. Missing when only Sources
   * deliver it. One field, so an Item is in at most one Own pile.
   */
  readonly ownPileId?: Id;
}

/** What an Item is: a Plain-text Item's text, or a Target URL. Exactly one of the two. */
export type ItemContent =
  | { readonly text: string; readonly targetUrl?: never }
  | { readonly targetUrl: string; readonly text?: never };

export type Item = ItemFields & ItemContent;

export const sourceKinds = [
  "steam-wishlist",
  "steam-library",
  "letterboxd-zip",
  "letterboxd-diary",
  "gog-wishlist",
  "gog-library",
  "text-file",
  "csv-file",
  "goodreads-csv",
  "imdb-csv",
  "openlibrary-shelf",
  /** Development only: rows typed into a field, for trying Sources out and for the e2e tests. */
  "fake",
] as const;
export type SourceKind = (typeof sourceKinds)[number];

export interface Source extends Entity {
  readonly kind: SourceKind;
  /** E.g. "Steam wishlist: Ana". */
  readonly name: string;
  /** Kind-specific, e.g. a profile identifier or the original file name. */
  readonly config: Readonly<Record<string, string>>;
  /** Import option: the Type of its Items, or `mixed` (§5.5). The Type implies the Catalog (§5.5.2). */
  readonly type: ItemType | "mixed";
  /** Import option: new Items get `metadataMode = catalog`, which shows the catalog entry's preview once one exists. */
  readonly useSharedMetadata: boolean;
  /** Import option (§5.7.5): its Items' fetched Prices show. Always false for a kind that doesn't offer it. */
  readonly includePrices: boolean;
  readonly autoRefresh: boolean;
  readonly lastRefreshedAt: Timestamp | null;
  readonly lastError?: string;
  /** The Source's Pile, in Pile order. */
  readonly itemIds: readonly Id[];
}

/** A Pile the user made, to fill by hand (§4.9). My pile has no record: it is always there. */
export interface OwnPile extends Entity {
  readonly name: string;
  /** The Type of what is added to it by hand, where its link implies none (§5.5.3). Missing: Mixed. */
  readonly type?: ItemType;
  /** What is added to it by hand gets `metadataMode = catalog` (§5.5.3). Missing: off. */
  readonly useSharedMetadata?: true;
}

export const themes = ["light", "dark", "system"] as const;
export type Theme = (typeof themes)[number];

/**
 * Identifies My pile wherever a Pile is named by id (`Settings.openPileId`). A Pile the user made has its
 * `OwnPile`'s id, and a Source's Pile its Source's.
 */
export const MY_PILE_ID = "my-pile";

/**
 * In place of a Pile's id, the Default Pile (§4.9) of the Board a page goes to (§18.3). It names no Pile, and is never
 * stored in sortpile's data.
 */
export const DEFAULT_PILE_ID = "default-pile";

/** Stored as `Settings.openPileId` when the owner closed the open Pile: no Pile is open. (`null` means none chosen: My pile shows.) */
export const NO_OPEN_PILE_ID = "no-pile";

/** The Piles panel's default, minimum and maximum width in px (§7.1) *(default)*. */
export const PILES_WIDTH_DEFAULT = 320;
export const PILES_WIDTH_MIN = 200;
export const PILES_WIDTH_MAX = 640;

/** The one Settings record. */
export interface Settings {
  readonly theme: Theme;
  readonly pilesPanelOpen: boolean;
  /** The Piles panel's width in px when open (§7.1). Missing: `PILES_WIDTH_DEFAULT`. */
  readonly pilesPanelWidth?: number;
  /** A Pile's id, `NO_OPEN_PILE_ID`, or `null`: none chosen, so My pile is open. */
  readonly openPileId: Id | null;
  readonly activeBoardId: Id | null;
  readonly boardOrder: readonly Id[];
  /**
   * The Piles as the user ordered them in the Piles panel (§4.6), by Pile id.
   * Empty until one is moved, and without the Piles added since: `pileIdsInOrder` says where those go.
   */
  readonly pilesPanelOrder: readonly Id[];
  /** The sort of each Pile, by Pile id. A Pile in its Initial order has no entry (§10.4). */
  readonly pileSorts: Readonly<Record<Id, NonNullable<Sort>>>;
  /** The filter of each Pile, by Pile id. A Pile with no active field has no entry (§10.3). */
  readonly pileFilters: Readonly<Record<Id, NonNullable<Filter>>>;
  /** The Pile colours (§7.7), by Pile id. A Pile with none has no entry. */
  readonly pileColors: Readonly<Record<Id, CardColor>>;
  /**
   * The main default (§4.9): the Own pile that takes what is added on a Board without its own. Missing: My
   * pile. `defaultPileId` reads it.
   */
  readonly defaultPileId?: Id;
  /**
   * The Store country (§5.7.3): an ISO 3166 two-letter code. Missing until the web app fills it from the
   * browser's locale, which core can't read.
   */
  readonly storeCountry?: string;
  /**
   * The Preferred currencies (§5.7.4): codes of `CURRENCIES`, without repeats, that shorten the Manual
   * price's currency picker. Missing or empty: none.
   */
  readonly preferredCurrencies?: readonly string[];
  /** The owner's own JSON-LD type → Type pairs (§5.5.1), added to core's table. Empty by default. */
  readonly typeMappings: Readonly<Record<string, ItemType>>;
}
