/**
 * The Source support list (SPEC §7.11): what each Source can do and how well, by category.
 * `SourceSupportDialog` renders it. It says what the code does: when a Source's support changes, change
 * its entry here. Where each fact comes from: the kinds the Add Source dialog offers
 * (`sources/adapters.ts`, SPEC §6), the links with a key (`core/urls/normalize.ts`, §5.2), the providers
 * (§5.3), catalog matching (§5.5.4) and Prices (§5.7).
 */

/** What a Source can be asked to do, in the order the list shows them. */
export const SOURCE_ACTIONS = [
  "library",
  "wishlist",
  "lists",
  "link",
  "text",
  "file",
] as const;
export type SourceAction = (typeof SOURCE_ACTIONS)[number];

export const ACTION_NAMES: Readonly<Record<SourceAction, string>> = {
  library: "Import library",
  wishlist: "Import wishlist",
  lists: "Import watchlist, lists, diary, shelves",
  link: "Paste a link",
  text: "Type or paste text",
  file: "Import a file",
};

export type Support = "yes" | "partly" | "no";

/** The status in words, for the legend and for a screen reader, which skips the symbol. */
export const SUPPORT_NAMES: Readonly<Record<Support, string>> = {
  yes: "Supported",
  partly: "Partly supported",
  no: "Not supported",
};

export const SUPPORT_SYMBOLS: Readonly<Record<Support, string>> = {
  yes: "✓",
  partly: "◐",
  no: "✕",
};

export type ActionSupport = {
  action: SourceAction;
  support: Support;
  /** What it gives, or how it falls short. Required unless the action is wholly supported. */
  note?: string;
};

/** A Source and the actions that apply to it; an action it has no use for is left out. */
export type SupportedSource = { name: string; actions: ActionSupport[] };

export type SourceCategory = { title: string; sources: SupportedSource[] };

export const SOURCE_SUPPORT: readonly SourceCategory[] = [
  {
    title: "Games",
    sources: [
      {
        name: "Steam",
        actions: [
          {
            action: "library",
            support: "yes",
            note: "From a public profile whose game details are public. Games get completion times from IGDB, where it has them.",
          },
          {
            action: "wishlist",
            support: "partly",
            note: "In your wishlist's order, with Prices, and completion times from IGDB. Your wishlist's own categories aren't imported.",
          },
          {
            action: "link",
            support: "yes",
            note: "A store page: preview, Price in your Store country, platforms, Steam Deck, VR and demo facts, IGDB match with its completion times.",
          },
        ],
      },
      {
        name: "GOG",
        actions: [
          {
            action: "library",
            support: "yes",
            note: "From a public profile. Games get completion times from IGDB, where it has them. A game sold in a pack shows its own title and cover.",
          },
          {
            action: "wishlist",
            support: "yes",
            note: "From a public profile, with Prices, and completion times from IGDB.",
          },
          {
            action: "link",
            support: "yes",
            note: "A game page: preview, Price in your Store country, IGDB match with its completion times.",
          },
        ],
      },
      {
        name: "IGDB",
        actions: [
          {
            action: "link",
            support: "yes",
            note: "A game page: cover, rating, release date and genres. No Price and no completion time.",
          },
        ],
      },
      {
        name: "Humble, Fanatical",
        actions: [
          {
            action: "link",
            support: "partly",
            note: "A game page: preview from the page, Price through IsThereAnyDeal when its title matches the page's. A bundle gets no Price.",
          },
        ],
      },
    ],
  },
  {
    title: "Films",
    sources: [
      {
        name: "Letterboxd",
        actions: [
          {
            action: "lists",
            support: "yes",
            note: "Watchlist, lists and diary from your export ZIP, with your ratings, likes and diary tags. Films TMDB knows show their runtime. The diary also tops up from your public RSS feed.",
          },
          {
            action: "link",
            support: "partly",
            note: "A film or review link shows its film, with its runtime, only when Wikidata knows the film. Letterboxd pages are never read.",
          },
          {
            action: "file",
            support: "yes",
            note: "Your Letterboxd export ZIP.",
          },
        ],
      },
      {
        name: "IMDb",
        actions: [
          {
            action: "lists",
            support: "partly",
            note: "Your watchlist, lists and ratings from their CSV exports, with your ratings. Films get TMDB's preview, with their runtime. A TV series or episode shows only its title, with no image. Only a newer export refreshes them. Your notes on a list aren't imported.",
          },
          {
            action: "link",
            support: "partly",
            note: "A film shows TMDB's preview, with its runtime. A TV series or episode shows no preview. IMDb title pages are never read.",
          },
          {
            action: "file",
            support: "yes",
            note: "Your IMDb export of a watchlist, a list or your ratings, a CSV file each.",
          },
        ],
      },
      {
        name: "TMDB",
        actions: [
          {
            action: "link",
            support: "partly",
            note: "A film page shows TMDB's preview, with the runtime. A TV series page is read like any other page.",
          },
        ],
      },
    ],
  },
  {
    title: "Books",
    sources: [
      {
        name: "Goodreads",
        actions: [
          {
            action: "lists",
            support: "partly",
            note: "Your shelves from your library export, with your ratings, and your own shelves as tags. Covers come from Open Library, for the books it knows. Only a newer export refreshes them, those you choose: Goodreads has no feed any more. Reviews and notes aren't imported.",
          },
          {
            action: "link",
            support: "partly",
            note: "A book link shows its book only when Open Library knows the link and matches it to one book. Goodreads pages are never read.",
          },
          {
            action: "file",
            support: "yes",
            note: "Your Goodreads library export, a CSV file.",
          },
        ],
      },
      {
        name: "Open Library",
        actions: [
          {
            action: "lists",
            support: "yes",
            note: "The three shelves of a public reading log: Want to Read, Currently Reading and Already Read. Your own lists aren't imported.",
          },
          {
            action: "link",
            support: "yes",
            note: "A work, edition or ISBN page: cover, title, author, year and rating. An ISBN of several different books, such as a boxed set's, shows none.",
          },
        ],
      },
    ],
  },
  {
    title: "Other sites and text",
    sources: [
      {
        name: "Any other link",
        actions: [
          {
            action: "link",
            support: "partly",
            note: "Preview and Price from what the page says about itself. Sites that block automatic previews show none: set a manual preview. A sortpile Share link shows none either.",
          },
        ],
      },
      {
        name: "Plain text",
        actions: [
          {
            action: "text",
            support: "yes",
            note: "Type or paste lines into an add box: each line that isn't a link becomes an Item, with no preview, and a Card when typed into a List's box. Its Card editor can give it a Target URL later.",
          },
        ],
      },
      {
        name: "Text and CSV files",
        actions: [
          {
            action: "file",
            support: "partly",
            note: "A text file, one link or title per line. A newer file refreshes its Pile. Other CSV files than a Goodreads or an IMDb export aren't supported yet.",
          },
        ],
      },
    ],
  },
];
