# Grilling decisions log

Settled answers from the requirements grilling (December 2026), grouped by topic. This is the raw input for `docs/SPEC.md`. It records history, so don't build from it once SPEC exists. Terms follow `GLOSSARY.md`.

## Scope and principles

- Build our own: no existing tool combines Sources feeding Piles shared by all Boards, local-first storage and Share links. Closest tools: gameloggd, Yamtrack/Ryot/Floppy, Playnite, Trello.
- Clean rewrite, keeping Nullboard's ease of use and performance (ADR 0003).
- Performance and legibility first: nothing flashy, almost no animation. Target: a 1,000-Card Board renders in under ~200 ms.
- Non-commercial, permanently (ADR 0001).
- No scraping (ADR 0004).
- The current steam-wishlist-demos project stays as it is. It's only a reference.
- Any URL that identifies a thing can be an Item: games, films, books (after the prototype), products for gift lists, and so on. Plain-text Items are fully valid, so the app also works as a simple to-do list.

## Stack and architecture

- Svelte 5 + TypeScript + Vite, plain CSS, our own pointer-events drag module. Node + TypeScript backend (ADR 0005).
- User data in IndexedDB behind a storage interface. The server keeps no user data; it only has a SQLite cache of shared metadata (ADR 0002).
- Later: deploy to fly.io (medium term), user accounts with managed Postgres or the user's cloud storage (long term).

## Boards, Lists, Cards

- Several Boards: create, rename, delete, switch.
- An Item appears at most once per Board, so dragging moves it. It can appear on any number of Boards. (The owner may revisit this after testing.)
- A Card can override the Item's title and carry a note, on that Board only.
- Deleting a List returns its Cards' Items to unplaced, so they show in their Piles again.
- Deleting a Board drops its Cards and keeps the Items.

## Sources and Piles

- One Pile per Source. A Pile is a read-only mirror of its Source. The Piles panel hides Items already placed on the current Board, with a toggle to show them.
- Refreshing a Source adds new Items. An Item that left the Source:
  - with Cards on any Board → it becomes an Orphan and moves to My pile, tagged with its original Source;
  - with no Cards → it is removed.
- Deleting a Source asks the user whether to delete its placed Cards too. Cards that are kept become Orphans in My pile.
- My pile holds hand-added Items and Orphans. It is never refreshed, and its Items can be edited.
- Pile order: the Source's ranking if it has one, otherwise the order of delivery. After an Item is placed, its source rank matters only as metadata for optional sorting and filtering.

## Items and metadata

- An Item has a Target URL (where a click goes) and a Metadata URL (where the preview comes from; defaults to the Target URL).
- The Metadata URL can be the Target URL, the catalog entry's URL (shared metadata), or any custom URL. A custom URL is the remedy when a preview fails (e.g. an Amazon link whose preview comes from IGDB). Typing a title and an image URL by hand is the last resort.
- Catalogs: IGDB for games, TMDB for films, Open Library for books (later).
- A catalog entry is set only by an exact match: the provider's ID (Steam appid, GOG ID, IMDb tt-ID), or for Letterboxd rows, a TMDB search on title + year that returns exactly one film. No fuzzy matching. Anything else keeps its own preview or stays a Plain-text Item.
- Import options per Source:
  - an optional Type (game / film / book / product / other / mixed);
  - a metadata provider chosen from the presets for that Type;
  - a "use shared metadata" switch.

  These are the Source's defaults. Each Item can override them, and so can a bulk action on a whole Pile. Known sites set the Type automatically. A mixed Source has no presets, and each Item gets its Type from its URL or has none.
- Duplicates are not merged by default. At import the user can choose to merge them and which Source wins. Items that aren't merged show a duplicate marker with a tooltip, plus a control to merge or unmerge each Item by hand (e.g. the same game on Steam and GOG, where only the GOG one is wanted).
- Price: out of the prototype.
- Provider tags (Steam store tags, GOG and TMDB genres) are read-only and refresh with the metadata. User tags are planned from the start and built later. Steam wishlist user tags (e.g. "cozy-for-me") are used if an endpoint exposes them; this gets a spike in M2.

## Sources in scope

- Steam:
  - wishlist: `IWishlistService/GetWishlist`, no key;
  - library: `IPlayerService/GetOwnedGames`, needs the server's API key and a public profile;
  - metadata: `IStoreBrowseService/GetItems`, no key, about 250 appids per GET, `country_code` required, returns hashed asset URLs.
- Letterboxd: the user's data-export ZIP (`watchlist.csv`, `lists/*.csv`: Name, Year, boxd.it URI). Preview "Name (Year)", plus a TMDB catalog entry when there is a single exact match.
- GOG:
  - library: the public profile's `/u/<user>/games/stats` JSON;
  - wishlist: a JSON blob in the public wishlist page, of which only page 1 (100 items) is reachable so far. Spike paging first; if that fails, warn "only 100 of N";
  - metadata: `api.gog.com/products`.
- Text and CSV files. Generic URL previews from Open Graph tags and product data on the page.
- Later: IMDb CSV export, Trakt (the first live film Source), books, itch.io.

## Sorting and filtering

- Filter fields:
  - origin: current Pile and original Source;
  - Type, site, source rank, date added, Rank on list, rating, release date;
  - Placed, Orphan;
  - Provider tags, User tags.
- Chips with three states: off / include / exclude. Included values within one field are combined with OR, different fields with AND. Text search is one more filter. (May be refined in the filtering milestone.)
- Filters exist per Board, per List and per Pile. A List shows Cards that pass the Board filter AND its own filter. Each level has a clear button with an active-filter count, plus "reset all". All settings are remembered. Named views come later.
- Every sort is temporary, and Reset returns to the Initial order.
- While a List is sorted:
  - dropping a Card into it puts the Card where the sort says;
  - reordering within it is disabled, with the hint "Reset sort to reorder";
  - "Keep this order" makes the sorted order the new Rank on list.
- Sorting a Board rearranges its Lists, e.g. by title, number of Cards or dominant Type. It does not sort the Cards inside them.

## Sharing, Backup, Export

- Backup: full JSON export and import of all data, in M1.
- Export: a Board as text or markdown in M1, with CSV later.
- Share link: a Board's Lists and Cards, as compact references, compressed into the URL's `#` fragment. The receiver gets a new copy of the Board, previews are fetched again on their side, and Piles are not included. Short links wait for accounts.

## Everyday use

- Piles panel: a collapsible left sidebar listing every Pile, with its count and refresh button. One Pile is open at a time, showing its Items in a compact list you drag from. My pile is always at the top.
- Card face: small image, title (or the Card's title override), site label, rating, `#N` rank badge, note icon. A compact mode per Board shows titles only.
- Adding by hand: an "add card" box at the bottom of each List, and one at the top of My pile. Pasting several lines creates one Item per line.
- Undo/redo for every Board operation, kept for the session (Ctrl+Z / Ctrl+Y).
- Sources are instances: several of the same kind are allowed (e.g. "Steam wishlist: Ana" for a gift list).
- Refresh: by hand, per Pile or "refresh all". Automatic refresh on open is configurable per Source and **off by default**. File Sources refresh only when a new file is uploaded.
- Every Pile is visible on every Board, with no per-Board hiding. Later: Boards can be grouped (word to be decided; avoid "category", which clashes with Type), and groups can be shown or hidden.
- Desktop first: mouse dragging, plus shortcuts for undo/redo, `/` search, Enter to add, Esc to cancel. Touch works through pointer events but isn't polished. No phone layout in the prototype.

## Milestones (agreed order)

1. M1 Board slice: no server. Boards, Lists, text and URL Cards, drag, IndexedDB, Backup, text and markdown Export, undo/redo, the performance test. The owner tests here and may change course.
2. M2 Server + Steam: backend, SQLite cache, the GetItems spike, wishlist and library Sources, Piles panel, refresh, the Steam wishlist-tags spike.
3. M3 Films: TMDB catalog entries, Letterboxd ZIP Source.
4. M4 Filtering and sorting.
5. M5 Files: text/CSV Source, generic product previews, Metadata URL overrides, CSV Export.
6. M6 GOG + game catalog entries: IGDB, GOG Sources, Duplicate merge options and controls.
7. M7 Deploy + Share links.

## Build plan format

Reuse zoomreader's system:
- `docs/BUILD_PLAN.md` holds the working rules;
- one file per milestone with a table of steps;
- one file per step with Goal / Do / Done when / Blocked by;
- a `step` script lists Ready steps.

Work happens on one branch and PR per step. Mostly a single agent, but steps declare their blockers so independent ones can run in parallel.

## Name and nesting

- App name: **sortpile** (finalists were shelfboard and lists-lists-lists). The starting groups are called **Piles**, not Shelves.
- Lists stay flat, with no List inside a List: true nesting would turn the board into an outliner. After the prototype: **Sections** (header rows that group Cards inside a List) and **Board links** (a Card that opens another Board).
