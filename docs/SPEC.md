# sortpile: specification

The current design and the source of truth for what to build. Steps cite it by § number. Vocabulary is in [GLOSSARY.md](../GLOSSARY.md), and the reasons for hard-to-reverse choices are in [adr/](adr/). Numbers marked *(default)* are settings or named constants, never values scattered through the code.

## §1 Purpose and principles

sortpile lets a person gather Items from many places (Steam wishlist and library, GOG, Letterboxd watchlist, diary and lists, IMDb lists and ratings, Goodreads and Open Library shelves, text and CSV files, any URL, plain text) into **Piles**, then distribute them as **Cards** across the **Lists** of their **Boards**. Typical uses: deciding what to play next, splitting a watchlist by mood, a gift wishlist, a plain to-do board.

1. **Fast and legible first.** Nullboard is the benchmark for feel: plain, dense, instant. No visual flourishes, and no animation apart from the drag ghost and a drop indicator. Performance budget in §14.
2. **Local-first.** All user data lives in the browser (ADR 0002). The server stores no user data. Only two things, when the user asks for them, put a copy elsewhere: Sync, in their own Dropbox (§17), and a Share link (§13), which keeps one Board on our server for a week at most, encrypted so that the server can't read it (ADR 0011). §13.5.3 says what can outlast the link.
3. **Non-commercial** (ADR 0001). TMDB's attribution, its logo and its notice, is shown in the About panel, as TMDB's terms ask, and so is a link to IsThereAnyDeal, whose terms ask an app using its API to link to it or mention it, and a link to IGDB, credited as the source of game data (its API is free for non-commercial use under the Twitch Developer Services Agreement), and a link to Open Library as the source of book data. Cards and Pile rows don't credit the source of their metadata: their site label names where the title's link goes (§7.3).
4. **No scraping** (ADR 0004).
5. **Anything can be an Item**: a URL that identifies a thing, or plain text. Media get richer metadata, but nothing requires it.
6. **Desktop first.** Mouse and keyboard. Touch works through pointer events but isn't polished: a finger that rests on a Card or a Pile Item picks it up, to drag it or to flick it to the next Column (§8.11). A phone gets the same app with a few sizes of its own (§7.1).

## §2 Domain model

Plain data, defined once in `packages/core` and shared by the web app and the server. Every entity has a string `id` (nanoid-style, generated on the client) and `createdAt`/`updatedAt` timestamps.

- **Board**: `name`, `columns` (ordered left to right = the Initial order of Columns), each `{ id, listIds }` with its Lists top to bottom, never empty, and an id unique across Boards (§3.2), `compact` (boolean), `showPrices` (boolean, default on), optional `locked` (`true` when the Board is locked, missing otherwise, §3.6), optional `hiddenPileIds` (the Piles the Piles panel leaves out while the Board is open, by Pile id, missing when it shows them all, §7.2), `filter` (§10), `sort` (§10). It holds any Item once, unless a List moved from another Board brings a second Card of it (§3.4).
- **List**: `boardId`, `title`, optional `color` (a List colour, with a Card colour's values, missing for none, §7.7), `cardIds` (ordered = Rank on list), `filter`, `sort`.
- **Card**: `listId`, `itemId`, optional `titleOverride`, optional `note`, optional `color` (a Card colour: a preset's name or `#rrggbb`, missing for none, §7.7), optional `checked` (`true` when the Card is Checked, missing otherwise, §7.8).
- **Item**:
  - `text` (Plain-text Item) **or** `targetUrl`.
  - `metadataMode`: `target` | `catalog` | `custom`. `metadataUrl` is derived from it: the Target URL, the catalog entry's URL, or `customMetadataUrl`.
  - `type`: `game` | `film` | `book` | `product` | `other` | unset.
  - `preview?`: `{ title, site, authors?, imageUrl?, rating?, ratingLabel?, releaseDate?, description?, price?, country?, storeFacts?, fetchedAt }`, where `authors` are a book's, in the Catalog's order, `rating` is 0–100, `releaseDate` is an ISO date, cut to `YYYY-MM` or `YYYY` when only that much is known, and `price` is a Price (§5.7) with its own `fetchedAt`, as last fetched. `country` is the Store country (§5.7.3) a provider that prices by country (Steam, ITAD) answered for, with or without a Price. `storeFacts` are a Steam game's store facts (§5.1).
  - `manualPreview?`: title and image typed by hand, or taken from the page an Item was added from (§18.5). It wins over `preview` (§5.4).
  - `manualPrice?`: a Price typed by hand. It wins over `preview.price` (§5.7).
  - `catalogEntry?`: `{ catalog: 'igdb' | 'tmdb' | 'openlibrary', id, url }`.
  - `completionTimes?`: `{ hastily?, normally?, completely?, count?, gameId, fetchedAt }`, a game's completion times as last fetched (§5.8), in seconds. `gameId` is the `id` of the catalog entry they belong to. With none of the three times, IGDB had none when it was asked.
  - `manualCompletionTime?`: a completion time typed by hand, in seconds. It wins over `completionTimes` (§5.8).
  - `catalogQuery?`: `{ title, year }`, the title and year a Source row gave, or `{ gogProductId }`, the GOG product id a GOG Source row or page gave, or `{ isbn, goodreadsId? }` or `{ goodreadsId }`, a book's ISBN and Goodreads book id, used to look up the catalog entry (§5.5.4).
  - `rowTitle?`: `{ title, authors? }`, a book's title and authors as its Source row gave them, which show over the preview's (§5.5.5).
  - `providerTags: string[]`, `userTags: string[]`. `userTags` are the User tags the user gave the Item in sortpile; those its Sources deliver are on its `origins` (§4.3). The Item's User tags are both together, each once.
  - `origins`: one per Source that currently delivers the Item: `{ sourceId, sourceRank?, receivedIndex, addedToSourceAt?, ownRating?, ownRatedAt?, liked?, userTags? }`. `ownRating` is the user's Own rating at that Source, 0–100 like `preview.rating` but in steps of 10 (a Letterboxd half star), missing when unrated; `ownRatedAt` is when the Source says it was given; `liked` is `true` when the user liked the Item there, missing otherwise. `userTags` are the User tags the Source delivered (a Letterboxd diary entry's Tags), missing when none. They are the Source's data, like its rank (§6 says which Sources bring them).
  - `originalSourceId?`: the first Source that delivered the Item, kept when it becomes an Orphan.
  - `ownPileId?`: the Own pile that holds it (§4.9), `my-pile` for My pile; missing when only Sources deliver it. An Item is in at most one Own pile.
- **Source**:
  - `kind`: `steam-wishlist` | `steam-library` | `letterboxd-zip` | `letterboxd-diary` | `gog-wishlist` | `gog-library` | `text-file` | `goodreads-csv` | `imdb-csv` | `openlibrary-shelf`, later `csv-file` | `epic-library` (not built), and `fake`, offered in development builds only (for trying Sources out and for the e2e tests).
  - `name` (e.g. "Steam wishlist: Ana").
  - `config`: kind-specific, e.g. a profile identifier or the original file name.
  - Import options: `type` (one of the Item types, or `mixed`), `useSharedMetadata`, `includePrices` (§5.7). The Type implies the Catalog (§5.5.2).
  - `autoRefresh` (default **off**), `lastRefreshedAt`, `lastError?`.
  - `itemIds` in Pile order.
- **Own pile**: `name`, for each Pile the user made to fill by hand (§4.9). My pile is an Own pile too but has no record: it is always there.
- **Pile**: a Source's Pile is its `itemIds`. An Own pile, My pile included, is the Items whose `ownPileId` names it, in the order they were added to sortpile. All Piles are named by id in Settings and on Boards: a Source's, an Own pile's, or `my-pile`.

Settings (one record): `theme` (light/dark/system), `pilesPanelOpen`, `pilesPanelWidth` (optional), `openPileId`, `activeBoardId`, `boardOrder`, `pilesPanelOrder` (§4.6), `pileSorts`, `pileFilters` (§10.3), `pileColors` (§7.7), `storeCountry` (§5.7), `preferredCurrencies` (optional, §5.7), `typeMappings` (§5.5.1).

Deleting an Item removes its Cards everywhere and takes it out of every Pile, Own piles and Sources' alike. An Item exists as long as it is in some Pile (a Source's or an Own pile). An Item in no Pile is deleted.

## §3 Boards, Lists, Cards

1. Boards: create, rename, delete (with confirmation), switch, reorder in the main menu (§7.1). Deleting the active Board opens the first remaining one, or an empty "create a board" state. A first run, with no Boards, Sources, Own piles or Items, opens instead on a starter Board, "My first board (click to rename me)", holding one empty List, "My first list (click to rename me)"; it is created without an undo step, so Undo has nothing to take back.
2. Lists: add, rename inline, colour (§7.7), delete, and move by dragging the List header: above or below a List of any Column, or between Columns as a Column of its own (§8.5). A Board's Lists live in **Columns**: a Column holds one or more Lists, top to bottom, and the Board shows its Columns side by side (§7.1). Its Lists in **reading order** are Column by Column, left to right, and top to bottom in each. Adding a List makes a new Column at the end holding it. Stacking a List into another Column is done by dragging its header. From its menu a List can "Move up" or "Move down" within its Column, and "Move to own column" (a new Column right after its own), each shown only when it applies; the same moves are on Alt+arrows in its header (§7.5). Each is one undoable operation, and the List's header keeps the focus. "Move to another board…", shown when there is another Board that isn't locked (item 6), opens a dialog of those Boards in the main menu's order. Choosing one moves the List, with all its Cards, those a search or filter hides too, into a Column of its own at the end of that Board, as one undoable operation; a List alone in its Column takes the Column along, and so its width. The open Board stays open, the focus goes to the next List's title (or the previous one's, or "+ Add list"), and a message under the top bar says where the List went and how many of its Cards were Placed there already (item 4). It goes when dismissed, with the user's next operation, undo or redo, or when another Board opens or all data is replaced (§11.4, §17.2.5). Deleting the last List of a Column removes the Column. Deleting a List deletes its Cards. Their Items become unplaced and show up in their Piles again. No confirmation is needed, because no Item is lost and undo exists.
3. Cards:
   - **Created** by dragging an Item from a Pile onto a List, or by the add box (§7.4), which also takes an Item from any Pile by its name.
   - **Moved** by dragging, within a List or to another List of the same Board. To another Board, Cards go only with their whole List (item 2).
   - **Moved back to its Pile** with a hover control, `<`, named "Move to Pile", or the Delete key on a focused Card. Only the Card is deleted: the Item never left its Pile, and shows there as unplaced again.
   - **Item deleted** with Ctrl+click on the same control, which shows ✕ while Ctrl is held, or Ctrl+Delete on a focused Card: the Item itself is deleted (§2), from every Board and every Pile, as the control's tooltip says, with no confirmation, because undo brings it back. A later refresh of a Source that still delivers the Item adds it again as a new Item.
   - **Checked** with the box that replaces its Rank-on-list badge on hover, or the Space key on a focused Card (§7.8).
   - **Editable**: double-click opens the Card editor (title override, note, Card colour, §7.7). Editing the Item's own fields (§5.4) is in the same editor, in a separate section. A Plain-text Item can be given a Target URL there, which replaces its text (§2): each of its Cards with no title override, on every Board, takes the text as one, in the same operation. The section includes the Item's User tags: its own as chips with a ✕, a text input that adds one on Enter (or several, comma-separated) and suggests the tags other Items have, read from the state, and below them, apart and without a ✕, the tags its Sources delivered (§4.3). Save applies the tags with the rest, as one operation.
4. **Once per Board.** An Item is **Placed** on a Board when it, or one of its Duplicates (§5.6), has a Card there, and a Board doesn't take a second Card for the same game or film: a Placed Item can't be dragged from its Pile (§7.2), and adding one by hand asks first (§7.4). Two things are exceptions. A List moved from another Board (item 2) keeps all its Cards, so that no note, colour or tick is lost: the Board may then hold several Cards of one Item, which each say so with ⧉ (§5.6), or of Duplicates, whose Cards name the same Piles. Editing is the other: when an Item's new Target URL makes it a Duplicate of another Item with a Card on the Board, both Cards stay, with no question. The Piles panel hides Placed Items, and shows them dimmed when "show placed" is on.
5. Board names and List titles are plain text, at most 200 characters *(default)*.
6. **Locked.** A Board can be locked with a button beside its name (§7.1), so that a Board seldom touched isn't changed by accident.
   - While it is locked, its name, Lists and Cards can't change: nothing on it is added, moved, renamed, coloured, checked, edited or deleted, no List moves to it from another Board, and the Board can't be deleted.
   - Its controls for those are gone, and its Cards, its Lists and the Piles' rows don't drag, and don't move from the keyboard (§7.5) or by a flick (§8.11), while it is open. A Card there shows no "Type?" chip (§5.5.1), and its "no preview" mark (§5.4) is no button. With no control to leave room for, its Price, or its title when it has none, reaches the Card's right edge.
   - A change from elsewhere that would reach it is refused with a message naming the Board: deleting an Item that has a Card there, or a Source together with its Cards there. "Keep Cards" works.
   - What only chooses how it shows still works: the search, the filter, compact, Show/Hide prices, the Piles it shows (§7.2), collapsing a List, a Column's width, and its place in the main menu. So do Links, Exports, Share links (§13.5), and refreshes and previews, which never add or remove a Card. An Item is shared (§2), so an edit of it on another Board shows here too.
   - Locking and unlocking are operations (§9), so undo unlocks a Board before it takes back any change made there before the lock.

## §4 Piles and Sources

1. **Adding a Source** opens a dialog: kind, kind-specific fields (profile, file), name (prefilled), and import options (§5.5). The first fetch fills its Pile. Where the kind has parts to pick (the shelves of an Open Library reading log), several can be ticked: each becomes its own Source, named for its part, all in one step, and if one can't be fetched none is added. A Pile holds exactly what its Source delivers, whatever other Piles hold (§5.6).
2. **Pile order**: the Source's own ranking when it has one (Steam wishlist priority, Letterboxd list position), otherwise the order of delivery (`receivedIndex`).
3. **Refreshing a Source** fetches again and compares by Item identity (the normalized Target URL, §5.2, or the text for plain-text rows, or for the Letterboxd diary the film's title and year, §6):
   - New Items are added at their rank. An Orphan of this Source (an Item in My pile with no origins whose `originalSourceId` is this Source) that is delivered again is re-adopted instead: it gets this Source's origin back, returns to the Pile and leaves My pile, and its Cards stay as they are. One that is in another Own pile by then isn't an Orphan any more: it stays there, and the Source gets an Item of its own, a Duplicate (§5.6).
   - Items still present get their rank, `addedToSourceAt`, Own rating, like and User tags updated: what the Source no longer has (a rating removed, a like taken back, a tag removed) goes from the origin. The one exception: an origin's Own rating dated later (`ownRatedAt`) than the row's rating, or than the day the row's Source knew the Item unrated, stays, so an older Letterboxd export doesn't undo a newer rating from the feed.
   - An Item no longer delivered loses this Source's origin. If it has no origins left:
     - with a Card on any Board, it becomes an **Orphan** in My pile, whatever other Own piles there are, with `originalSourceId` kept;
     - with no Cards, it is deleted.
   - Previews are re-fetched for Items whose cached metadata is older than the cache age (§12.3).
   - **User tags** a Source delivers are kept apart from the user's own: each origin holds the tags its Source last delivered, and a refresh replaces them, while the user's own (`Item.userTags`) are never touched by a refresh. The Item shows both together, each once. A Source's tags are not editable in sortpile: the user changes them at the Source; the user's own they add and remove in the Item editor (§3.3). An Item that loses an origin loses that Source's tags with it. Tags compare without case and surrounding spaces, and keep the spelling they first had.

   A **top-up** is a refresh that only adds: it adds new Items and re-adopts Orphans as above, and never removes or reranks an Item. The Letterboxd diary uses it with its RSS feed, which holds only the latest entries (§6). For an Item the Pile already holds, a top-up row gives only its like and its Own rating (the feed brings no tags, so the origin's User tags stay): the rating replaces the origin's unless the origin's `ownRatedAt` is later than the row's, and a row without one keeps the origin's.
4. **Refresh controls**: an entry in each Source's Pile menu (§7.2), and "Refresh all" at the top of the Piles panel. Automatic refresh is per Source and **off by default**. When on, the Source refreshes when the app opens if it is older than 24 h *(default)*. File Sources refresh only when a new file is uploaded to them, whatever its name. A text file refreshes the Pile it is uploaded to; a file that isn't text, or has no line to import, is refused and changes nothing (rule 7). An IMDb export does the same, and is refused too when it is the other kind than the Pile's: the ratings for a list, or a list for the ratings (§6). One Letterboxd export ZIP refreshes every Letterboxd Source of that user whose file is in it. Afterwards the Pile it was uploaded to says how many Piles it refreshed and, when the export holds files that aren't Sources yet, offers them with an "Add…" button; no dialog opens by itself. A Goodreads export doesn't name its member, so the user chooses which Piles it refreshes (rule 8). The Letterboxd diary also tops up from its RSS feed, by its Pile menu and by automatic refresh.
5. **Deleting a Source** asks: "Delete its N Cards from your Boards too?" with **Delete Cards** / **Keep Cards** / Cancel. Kept Cards' Items become Orphans in My pile (rule 3). Items with no Cards are deleted.
6. **My pile** is first in the Piles panel. The other Own piles (rule 9) follow, then the Sources' Piles, the oldest first in each, until the user moves a Pile, My pile included, by dragging its header row (§8.5) or with Alt+↑/↓ (§7.5). The order is saved in Settings by Pile id. Once the user has moved one, the Piles added later come after those already there, in that same order among themselves. A deleted Pile's place goes with it, as does its entry among the Piles a Board hides (§7.2). My pile is never refreshed. Every Own pile has its own add box (§7.4). Deleting an Item from its Pile row asks for confirmation when the Item has Cards.
7. A failed fetch keeps the Pile as it was and shows the error on the Pile header (`lastError`). Each failure says what to do, e.g. "This Steam profile's game details are private".
8. **An export that doesn't say whose it is** (Goodreads') opens a dialog when it is uploaded to a Pile. It lists every Pile of its kind with a checkbox, beside how many Items the refresh would add and remove.
   - A Pile the export has Items for starts ticked, unless another Pile holds the same shelf (below). One it has nothing for starts unticked and says so: a shelf that isn't in the export may have been deleted or renamed, and one of Goodreads' own three may be empty, but another person's export or a partial one looks the same.
   - Two people using one browser can each have a Pile of the same shelf, but one export fits only one of them. When several Piles hold a shelf the export has, only the one it was uploaded to starts ticked, and none of them when it was uploaded to a Pile of another shelf. The unticked ones say why.
   - Ticking a Pile the export has nothing for says how many Items that removes and how many of them, having Cards, move to My pile. The button names it too ("Refresh 2 Piles, empty 1") and is the only confirmation. The Pile is then emptied by a full refresh (rule 3), and stays until the user deletes it.
   - The button refreshes the ticked Piles as one operation (§9.2). It is disabled while none is ticked. Cancel and Esc change nothing, and an unticked Pile keeps everything, its last refresh time and its error included.
   - The numbers follow the data, should it change while the dialog is open.
   - The Pile it was uploaded to then says what became of the Piles ("The export refreshed 2 Piles, emptied 1 and left 1 as it was"), and has the "Add…" button of rule 4 only when the export holds a shelf that isn't a Pile yet.
   - When adding from such an export, its shelves that are already Piles are offered too, unticked and marked "already a Pile", since the export may be another person's. The second Pile of a shelf is named with a number, "Goodreads: Read (2)", until the user renames it.
9. **Own piles** are the Piles the user fills by hand. My pile is the built-in one: it can't be renamed or deleted, as there must always be a Pile for what is added by hand and for Orphans. The user can make others, each with a name (at most 200 characters, as a Board's, §3.5). No Source fills them, and no refresh changes them. An Item is in at most one Own pile. Deleting an Own pile either moves its Items to My pile, and their Cards stay, or deletes them with their Cards, except an Item that a Source delivers too, which only leaves the Own pile.

## §5 Items and metadata

### §5.1 Preview

A Card and a Pile row show the Item's preview. It is the `manualPreview` if one is set, otherwise the `preview` fetched from the Metadata URL. Without either, the row shows the bare URL's host and path. A Plain-text Item shows its text.

A Steam game's preview also holds its **store facts**, what the store says about the game it sells, for filtering (§10.1): `storeFacts: { platforms?, deckCompatibility?, vrOnly?, vrSupported?, hasDemo?, earlyAccess?, comingSoon?, productKind? }`. `platforms` lists `windows`, `mac` and `linux` (Steam's "SteamOS + Linux"); `deckCompatibility` is `verified`, `playable`, `unsupported` or `untested` (Steam's "Unknown"); `productKind` is `game`, `dlc`, `software`, `soundtrack` or `other`, and is never called a type, which is the Item's (§5.5). `vrSupported` is true of any game playable in VR, a VR-only one included. A missing field means unknown, never false; a preview from before a store fact was kept is fetched again when the app opens (§12.3). They are not shown on the Card or the Pile row.

### §5.2 Identity and normalization

`core/urls` normalizes known URLs into a stable key, used as the cache key and as Item identity within a Source:
- `store.steampowered.com/app/<id>/...` → `steam:app:<id>`
- `gog.com/<lang>/game/<slug>` → `gog:slug:<slug>`, from a GOG Source as from a link added by hand, so the two are the same Target URL. The GOG product id is not part of the key: an Item keeps it only to look up its catalog entry (§5.5.4)
- a GOG library game whose store page is a pack's, shared with other games of the same delivery → `gog:product:<id>`, which no provider handles: its preview is its row's (§6). Its Target URL is the pack's page with the product id in its fragment, `gog.com/en/game/<slug>#product=<id>`, which only a GOG Source writes; the fragment never reaches GOG
- `boxd.it/<code>` and `letterboxd.com/film/<slug>/` → `letterboxd:<code-or-slug>`. A member's review of the film, `letterboxd.com/<member>/film/<slug>/`, with or without a rewatch number after it (`…/<slug>/1/`), has the film's key and is looked up as the film (§5.5.4); its Target URL stays the review
- `themoviedb.org/movie/<id>` → `tmdb:movie:<id>`, and `igdb.com/games/<slug>` → `igdb:game:<slug>`: IGDB's pages carry only a slug, so an IGDB catalog entry's URL is that page and the IGDB provider looks games up by slug. The entry's `id` is IGDB's game id, which Duplicates compare (§5.6)
- `openlibrary.org/works/<OL…W>` → `openlibrary:work:<id>`, `/books/<OL…M>` → `openlibrary:edition:<id>` and `/isbn/<isbn>` → `openlibrary:isbn:<ISBN-13>`, whatever follows; an ISBN with a wrong check digit has no such key. `goodreads.com/book/show/<id>`, with or without a language before it (`/en/book/…`) or a title after the id → `goodreads:book:<id>`: the id is an edition's
- other URLs → `url:` followed by the lower-case host without `www.`, path without a trailing slash, query without tracking parameters (`utm_*`, `ref`, `fbclid`, `gclid`). The prefix keeps a host such as `letterboxd:2000` from ever equalling a service's key.

### §5.3 Metadata providers (server, §12)

The server picks a provider by the normalized key:
- Steam: `IStoreBrowseService/GetItems`, with `include_platforms` for the store facts (§5.1): `platforms.windows`, `.mac`, `.steamos_linux`, `.steam_deck_compat_category` (3 Verified, 2 Playable, 1 Unsupported, 0 Unknown) and `.vr_support.vrhmd` and `.vrhmd_only` (either one means VR is supported), then `is_early_access`, `is_coming_soon`, `related_items.demo_appid` (a game with a demo) and `type` (0 game, 4 DLC, 6 software, 11 soundtrack, any other value other). GetItems leaves out a flag that is false, and the demos of a game without one; without `platforms`, the platforms, Deck and VR facts are unknown (measurements/T2.md §4)
- TMDB: details by id
- IGDB: `games` by slug, many in one query: title, cover, rating (`total_rating`, shown from 5 ratings *(default)*), first release date, summary, and genres as Provider tags. Only an Item in catalog mode shows it, or one whose Target URL is an IGDB game page itself. Completion times are apart from it (§5.8)
- Open Library: `search.json` by work, many in one query: title, authors, cover by its id, first publication year, and rating (`ratings_average`, out of 5, shown from 5 ratings *(default)*). An edition's page (`/books/<OL…M>.json`) names the work to ask for, and its own title and cover, when it has them, show over the work's; an ISBN page's work is found by the ISBN (§5.5.4). A Goodreads page is never fetched, a book's (`goodreads:book:<id>`) or any other, nor as a custom Metadata URL, nor when another page redirects to it. No provider takes a book's key, and the generic one answers the rest as a site that blocks automatic previews (below). A book's Item shows its catalog entry's preview, or its row's. The web app never asks for an IMDb title page either (`imdb.com` or `m.imdb.com`), for the same reason (ADR 0004). Open Library's subjects are not Provider tags: they are too many and too mixed (measurements/K1.md §5)
- **generic**: fetches the page and reads what it says about itself, each field from the first of these that has it: JSON-LD (`Product`, `Movie`, `VideoGame`, `Book` and their kin, inside `@graph` and arrays too, parsed leniently: control characters in strings are tolerated), Open Graph tags, `twitter:` tags, `<meta name="description">`, `<link rel="image_src">`, `<title>`. It never guesses an image from the page's `<img>` elements. It also gives the page's JSON-LD type (§5.5.1) and its Price (§5.7). For `gog:slug:<slug>` keys it reads `https://www.gog.com/en/game/<slug>`, and gives the page's JSON-LD `sku` as the game's product id (`gogProductId`), for the GOG provider
- **GOG**: a GOG game page (`gog:slug:<slug>`). Its preview is the generic provider's, fetched once for every Store country; GOG's public `api.gog.com/products/prices` adds its Price in the Store country, asked by the page's product id (§5.7.2)
- **ITAD**, only while `ITAD_API_KEY` is set: a Humble store page (`humblebundle.com/store/<slug>`) or a Fanatical game page (`fanatical.com/<language>/game/<slug>`). Its preview is the generic provider's, fetched once for every Store country; IsThereAnyDeal adds that shop's Price in the Store country (§5.7.2). Without the key, or for the two stores' bundles and other pages, the generic provider keeps them, with no Price

Every provider returns the same `Preview` shape plus `providerTags`, which the web app moves to the Item, and the generic provider the page's type.

A page that refuses the fetch (401, 403, 429, 511, or a bot check) gives an error that says so: "This site blocks automatic previews. Set a manual preview or a custom Metadata URL." Many large stores do; that is expected, and ADR 0004 rules out getting around it.

### §5.4 When a preview fails

1. Show the URL as in §5.1, and mark the row with a small "no preview" indicator, whose tooltip gives the reason. On a Pile row it takes the empty image's place (§7.2). It shows when the fetch failed or the page gave neither a title nor an image; never while a preview is loading, and never on a Plain-text Item.
2. In the Item editor the user can set a **custom Metadata URL** (`metadataMode = custom`). Clicking still goes to the Target URL. Example: the Target URL is an Amazon page and the preview comes from IGDB.
3. As a last resort the user can type a title and an image URL (`manualPreview`). This is allowed for every Item, not only those in My pile, and the Item editor offers "clear manual preview". That also clears a title and image taken from a page (§18.5), which nothing tells from typed ones.

### §5.5 Types, Catalogs and catalog entries

1. Types: `game`, `film`, `book`, `product`, `other`, a fixed set (user-made Types are an idea for later). A Source may also be `mixed`: each Item's type then comes from its URL (Steam, GOG and IGDB → game, Letterboxd, TMDB and IMDb → film, Open Library and Goodreads books → book) or stays unset.

   A hand-added Item with a URL takes the Type its URL implies, by the same rule as a `mixed` Source's Items, when the line is added, and a Plain-text Item with no Type does when it is given a Target URL (§3.3); any other URL, and plain text, has none. An Item with no Type then takes one from its page's JSON-LD type through a table in core (`Product`, `ProductGroup`, `IndividualProduct` → product; `VideoGame`, `VideoGameSeries` → game; `Movie` → film; `Book` → book), then through the user's own mappings (`Settings.typeMappings`). A Type already set, by the user or a Source, is never changed. When the page's type is in neither, the Item's Pile row and Card show a small "Type?" chip, with no dialog; choosing a Type there sets it and remembers the mapping, so later pages of that type need no asking. A page with no JSON-LD type gets no chip.
2. Catalogs: **IGDB** for games, **TMDB** for films, **Open Library** for books. `product` and `other` have no Catalog. Their previews always come from their own page (the generic provider).
3. **Import options** per Source are defaults for its Items:
   - **type**;
   - **use shared metadata**: on means `metadataMode = catalog` when a catalog entry exists, otherwise `target`. On by default for the Letterboxd kinds, Goodreads and IMDb, whose pages are never fetched, off for the others: a game's IGDB preview has no Price and no store facts, so a Steam or GOG game keeps its store page's unless the user chooses the catalog. Catalog entries of games are fetched anyway, for Duplicates (§5.6).

   The Catalog is the one for the Item's Type. A choice of metadata provider comes back only if a Type gets a second one.

   An Item added by hand from an IMDb title link, a Letterboxd film link or a Goodreads book link takes `metadataMode = catalog`, and so does an Item whose Target URL is edited to one while it shows its own page: those pages refuse to be read, while the link names the film or book exactly. An Item with no Type edited to such a link also becomes a `film` or a `book`, or its entry would never be looked up. Any other hand-added Item takes `target`, and so does an Item edited from such a link to another page, unless the user chose its mode in the same edit.

   The IMDb title links, Letterboxd film links and Goodreads book links of a text file (§6) take `catalog` by the same rule when the file first brings them, though the Source's "use shared metadata" is off by default. Turned on, the option gives `catalog` to every link of the file; turned off, and applied to all Items, it leaves `catalog` to those links. A refresh keeps the mode of an Item the Pile already holds.

   Each Item can override these in its editor, and the Source settings dialog has "Save and apply to all Items", which saves the options and gives them to every Item of the Pile in one undoable step. Save alone changes only Items added later.
4. **Catalog entries are set only by an exact match**, never by fuzzy search:
   - Steam appid or GOG product id → IGDB `external_games` by `external_game_source` (1 = Steam, 5 = GOG; the old `category` field matches nothing, measurements/G1.md §5), many in one query, accepted only when the id's rows name exactly one game, for Items from Sources and Items added by hand alike. A Steam game's appid comes from its Target URL; a GOG game's product id from its Source row, or for a GOG link added by hand from its page's JSON-LD `sku`, which the generic provider returns with the preview (`gogProductId`, not stored in it) and the web app keeps as the Item's `catalogQuery`;
   - IMDb tt-id → TMDB `/find`;
   - Letterboxd export row (its `catalogQuery`) → TMDB `/search/movie` with the exact title and year, accepted only when it returns exactly one film whose title matches case-insensitively once typographic punctuation (dashes, curly quotes, the ellipsis character) is mapped to ASCII. `original_title`, popularity and a release-year tiebreak are not used (F1);
   - Letterboxd RSS entry → its own `tmdb:movieId`;
   - a Letterboxd film link with no `catalogQuery`, so one added by hand → the TMDB id that Wikidata holds for the film's slug (properties `P6127` and `P4947`), many slugs in one query to its public query service, accepted only when Wikidata gives the slug exactly one TMDB id. The slug is looked up as it is, never read as a title. A `boxd.it/<code>` link first gives its slug by the address it redirects to: the redirect is read, not followed, and no Letterboxd page is fetched (ADR 0004).
   - ISBN → Open Library's `search.json`, many in one query, only when its check digit is right. It is accepted when it gives exactly one work, or several that all have the same title (compared as for films) and the same authors, at least one, which are one book recorded more than once: then the one with the most editions, and on a tie the lowest work number. An ISBN whose works differ, such as a boxed set's, has no match (measurements/K1.md §2);
   - an Open Library link → the work it names, or the work its edition's page names; an ISBN link by the ISBN rule above. A work's link needs no lookup, as the entry is in it;
   - Goodreads book id, of a Goodreads export row with no match by ISBN or of a Goodreads link → Open Library's `id_goodreads`, by the same rule. No Goodreads page is fetched (ADR 0004). A book's title and author are never searched for: the one work they gave was mostly the wrong one (K1).

   Anything else has no catalog entry. "Hades" typed by hand is a Plain-text Item.
5. Catalog data never silently replaces a Source's preview. It shows only when `metadataMode = catalog`. A book from a file keeps its row's title and author even then (`rowTitle`), and takes the rest from its entry: an Open Library work often has its title in the original language (K1). They are kept apart from the preview, show with none, and give way to a manual preview's title and to the preview of a custom Metadata URL. Another Target URL drops them.

### §5.6 Duplicates

1. **Duplicates** are Items with the same `catalogEntry`, or the same normalized Target URL (§5.2), in different Piles or in the same one: two Items added by hand with one URL are Duplicates too. The relation carries through: when one Item shares a catalog entry with a second, and the second a Target URL with a third, all three are Duplicates. A Plain-text Item has none.
2. Duplicates are **never merged** (ADR 0006). Every Pile holds exactly what its Source delivers, and each Item keeps its own preview, Price, origins and tags.
3. Duplicates share their **placement**: an Item is Placed on a Board when it or any of its Duplicates has a Card there (§3.4). Placing the Steam copy of a game takes the GOG copy out of the GOG library's Pile too, on that Board.
4. **Pile marks.** A Card shows a small outlined logo (§7.1), 13 px *(default)*, for each Pile that holds its Item or a Duplicate of it: first the Piles that hold the Item itself, then those that hold only a Duplicate, each in the panel's order (§4.6). At most 3 *(default)* show. Each mark has the same tooltip, which names all the Piles in that order, also those left out: "In piles: GOG library, Wishlist, Humble", or "In pile: Wishlist" for one. It doesn't say which of them hold only a Duplicate. A Pile hidden on the Board (§7.2) has its mark too.
   - A mark has a stronger shade of its Pile's colour (§7.7), or the muted text's colour for a Pile without one, with a contrast of at least 3:1 on every Card colour preset, checked by a test. Each preset has a shade of its own; a custom colour is moved towards black in the light theme, and white in the dark one, until it shows. On a custom Card colour and on a Checked Card (§7.8) the marks take the text's colour.
   - They start the details line, before the site label, whose text wraps beside them when it is too long. On a Card with no such text they stand at the end of the title's line, so that it gets no line of its own for them, though a long title may wrap or be cut a little sooner. The compact face shows none.
   - A screen reader hears the names once per Card, on the compact face too: the tooltip's text. The Card editor shows the same text, for a phone, which has no tooltips.
   - A Card whose very Item has another Card on the same Board (§3.4) also shows ⧉ at the end of that line, on both faces, with a tooltip that names the Lists of the other Cards ("also on this Board, in: Wishlist").
   - Clicking a mark does nothing. A Card shows its own Item's preview and Price only.

### §5.7 Prices

1. A **Price** is `{ amount, currency, originalAmount?, fetchedAt, country? }`: whole minor units (cents) and an ISO 4217 currency code. `originalAmount` is set only when the store shows a discount. `country` is the Store country a Price was fetched for, set only where Prices depend on it (Steam, ITAD, GOG), so that a Price for another country is fetched again. An amount of 0 is a free game, shown as "Free". The app always shows the amount in major units with the currency's symbol, in the browser's number format: `35,99 €`.
2. Where fetched Prices come from:
   - **Steam**: `GetItems` with the Store country; the currency comes from core's table of Store countries, because Steam's answer names none (measurements/prices.md). The table lists the countries whose Prices differ from the United States'; any other country is asked as the United States, which charges it the same;
   - **ITAD** (Humble and Fanatical games, docs/measurements/I6.md): IsThereAnyDeal's game id for the page's title, an exact match after the store's own words (` | Humble Bundle`, `Buy … from the Humble Store`) and trademark signs are cut, asked once more without colons when nothing matches, then `/games/prices/v3` for that shop (Humble 37, Fanatical 6) in the Store country, without vouchers. The shop's deal gives the amount and currency, and its regular amount as `originalAmount` during a discount. No title match or no deal at that shop gives no Price, and the preview stays. An IsThereAnyDeal failure is logged, and the preview comes marked `priceFailed`, so the web app keeps the Price it had, shown as one it couldn't update (6); the server doesn't cache it, so the next request asks again. Bundles have Manual prices only;
   - **GOG** (docs/measurements/G1.md §4.1): `api.gog.com/products/prices?ids=<ids>&countryCode=<CC>&currency=<CUR>`, up to 100 *(default)* product ids a call, in the Store country table's currency when GOG sells the country in it (EUR for Romania, which gives Romania's regional price), otherwise in GOG's first currency for the country, learned from an answer without `currency`. `finalPrice` is the amount and `basePrice` the `originalAmount` when it is more; GOG writes every amount with two decimals (`"877800 JPY"` is ¥8,778). A product GOG doesn't sell in the country, or a page without a product id, gives no Price, and the preview stays. A GOG failure is handled as an IsThereAnyDeal failure: logged, `priceFailed`, not cached. The page's own Price is never kept;
   - **generic**: a JSON-LD `Offer` (`price`, `priceCurrency`, and a `StrikethroughPrice` specification as `originalAmount`). Its currency is the one the page served the server's location.
3. The **Store country** (`Settings.storeCountry`) is one app-wide setting, chosen from core's table of countries, each with its known currency, and Romania *(default)* until the user picks one, whatever the browser's locale. It applies wherever a store lets sortpile ask for a country (Steam, GOG, and Humble and Fanatical games through IsThereAnyDeal). Only the two-letter code reaches the server (ADR 0002).
4. A **Manual price**, typed in the Item editor (amount and currency), wins over the fetched one. The editor offers "clear manual price". Every Type takes a Price, films included, with no exception: TMDB gives a film none, so a film usually shows only a Manual price the user typed (a cinema ticket, say), though a film whose Target URL is a shop page can show that page's fetched Price under the rule of 5.
   The currency is chosen from core's fixed list of active ISO 4217 codes, each option showing its code alone (`RON`). The **Preferred currencies** (`Settings.preferredCurrencies`, one app-wide list) shorten that picker: when there are any, it offers them, then the Manual price's own currency if it isn't one, then a last option "Show more currencies…", which fills the same picker with every currency, a "★ Preferred" group first, and opens it again. While the setting is missing they are EUR and RON *(default)*; the user can remove either or both. When there are none (empty), the picker offers every currency, with an ℹ beside its label whose tooltip says to set Preferred currencies in Settings to shorten the list. They are edited in the settings, under the Store country, as chips with a ✕ and an "Add…" picker of the other currencies. Saving the Item editor with a Manual price adds its currency to them if it isn't there; nothing else is added for the user. Changes to them are stored at once and never undone, as the Store country's, and undoing that Save keeps the currency. Backup carries them with the other Settings. The Store country table's currencies stay as they are: Romania stays EUR there.
5. **Include prices** is an import option of a Source: on by default for the Steam wishlist, off for the Steam library, and not offered for the Letterboxd kinds, Goodreads, Open Library and IMDb. An Own pile (§4.9) always includes prices. An Item's fetched Price shows when any Pile it is in includes prices. That rule covers fetched Prices only: a Manual price always shows, though the Board's Show/Hide prices toggle (7) still hides it.
6. A fetched Price older than 1 day *(default)* is fetched again on load, like a stale preview (§12.3). While a fetch of a newer one fails, or gives no Price for an Item that keeps it (§18.5), the old Price stays, muted, with a clock icon and the tooltip "Price from <date>. Couldn't update it." A Price fetched for another Store country than the current one is shown the same way, with the tooltip "Price for <country name> from <date>. Couldn't update it.", and after a change of the Store country every Item whose preview was answered for a country (Steam games, GOG games, Humble and Fanatical games) is fetched again, with or without a Price.
7. Each Board has a **Show/Hide prices** toggle (`showPrices`), next to Compact, which hides every Price on the Board and in the Piles panel while that Board is active. Changing it is an undoable operation, as Compact is.
8. Each List's header shows its **List total** (§7.6): the shown Prices of its Cards, added up per currency.

### §5.8 Completion times

1. A game's **completion times** say how long it takes to complete: `hastily`, `normally` and `completely`, in seconds, with the number of submissions they come from. They are IGDB's (`game_time_to_beats`), asked by the `id` of the Item's IGDB catalog entry (§5.5.4), so a Steam or a GOG game has them in every metadata mode. HowLongToBeat has no official API and refuses automated requests, so sortpile never asks it for anything (ADR 0004).
2. An Item shows one time: the **Manual completion time** if there is one, otherwise the fetched `normally`, otherwise none. It never falls back to `hastily` or `completely`, so that the figure means the same on every Card. A time shows from a single submission, with the number in the tooltip. Fetched times show only while the Item's Type is game and they belong to its catalog entry.
3. A time is written in minutes under 1 hour, to the nearest half hour under 10 hours, and in whole hours from there *(defaults)*: `45 min`, `8½ h`, `73 h`.
4. The web app asks for them in requests of their own (§12.2), in the background: Cards, previews and catalog matches never wait for them, no Pile counts them as loading, and each shows when it arrives. It asks when the app opens and when an Item gets its catalog entry, for the Items that have none, whose times are of another entry, or whose times are older than 7 days *(default)*. That a game has none is kept with its date too, so it isn't asked about on every load. When a request fails, an Item keeps the times it had.
5. They are fetched data, not an operation: they aren't undone, and undo doesn't take them away (§9.2). They are kept on the Item and not in its `preview`, which is usually its store's.
6. The editor of a game, or of any Item with a Manual completion time, shows the fetched times, a field for the Manual completion time in hours with "Clear your time", and a link that opens HowLongToBeat's search for the Item's title in a new tab. Typing and clearing the time are part of the editor's one operation.

## §6 Source kinds

| Kind | How | Pile order | Notes |
|---|---|---|---|
| `steam-wishlist` | Server: `IWishlistService/GetWishlist/v1?steamid=` (no key) | `priority`; unranked games (`priority` 0) last, oldest first | The profile identifier is resolved as in steam-wishlist-demos' `resolve_steam_id` (steamID64, `/profiles/` URL, vanity URL or name; vanity resolution needs `STEAM_API_KEY`). Wishlist categories (the user's own tags) are not imported: Steam doesn't show them without the owner's sign-in (T2) |
| `steam-library` | Server: `IPlayerService/GetOwnedGames/v1` (needs `STEAM_API_KEY`, public game details) | delivery order | Private profile → a clear error |
| `letterboxd-zip` | Browser: the user uploads the Letterboxd export ZIP, which is unzipped and parsed client-side. The user picks `watchlist.csv` and/or files from `lists/`, and each choice becomes its own Source | list `Position`, otherwise row order (the watchlist's is oldest added first) | Columns `Date, Name, Year, Letterboxd URI`. A list file has a four-line header block (a version line, the list's own header and row, a blank line), then `Position, Name, Year, URL, Description`. URLs are `boxd.it` film links (F1). Preview "Name (Year)" from the row, never fetched from Letterboxd (ADR 0004). TMDB catalog entry only by the exact rule in §5.5. Every Letterboxd Source (the diary too) looks each film up by its `boxd.it` link in `ratings.csv` (`Date, Name, Year, Letterboxd URI, Rating`, ½–5 stars: the Own rating and `ownRatedAt`) and `likes/films.csv` (Liked); an export without them gives none. Each also gets, as User tags (§4.3), the union of the `Tags` of the film's `diary.csv` entries (`cinema, imax`, split on commas and trimmed), matched by `Name` and `Year` since `diary.csv`'s URIs are entries'; a film with no diary entry gets none. A list's own `Tags` (its header block) tag the list, not its films, and aren't read |
| `letterboxd-diary` | Browser: `watched.csv` (one row per film) and `diary.csv` (its watched dates) from the same export ZIP, chosen in the same dialog. Server: tops up (§4.3) from the user's public RSS feed `letterboxd.com/<user>/rss/`, an official feed | latest watched date, newest first: `diary.csv`'s latest `Watched Date` per film, by `Name` and `Year`; films with no diary entry last | The username comes from `profile.csv`. `diary.csv`'s URIs are diary entries, not films, so rows come from `watched.csv`. The feed holds only the latest 50 diary entries, hence the top-up. Feed entries carry their TMDB id, so they get an exact catalog entry. Rows are compared by the film's title and year (HTML entities decoded, NFC-normalized, exact case), not by URL, in the top-up and in the full refresh: the ZIP's `boxd.it` links and the feed's `letterboxd.com/film/` links never match (F1). A ZIP row that pairs with an Item from the feed keeps that Item and gives it the row's `boxd.it` URL. Own ratings and likes come from `ratings.csv` and `likes/films.csv` as for `letterboxd-zip`, never from `diary.csv`'s `Rating` (an entry's, not the film's); User tags from `diary.csv`'s `Tags`, as for `letterboxd-zip`. The feed brings no tags. The feed gives a film the `letterboxd:memberRating` of its newest logged entry that has one, dated by that entry's `pubDate` day, and the `letterboxd:memberLike` of its newest logged entry. When the export and the feed disagree, the newer rating wins (§4.3): a top-up keeps the export's when `ratings.csv`'s `Date` is later than the entry's, and a ZIP refresh keeps the feed's when the entry is later than the export's rating or, for a film the export doesn't rate, than the export's latest `Date` in `ratings.csv`, `likes/films.csv`, `watched.csv`, `diary.csv` and `watchlist.csv` |
| `gog-library` | Server: `gog.com/u/<user>/games/stats?page=N` (public profile), every page up to its `pages` (measurements/G1.md §1) | delivery order (GOG's `recent_playtime` sort) | 50 per page. The user enters their GOG profile in the Add Source dialog, as for Steam. Each row gives the product id (`game.id`), a store path (`game.url`, `/en/game/<slug>`), title and cover. Items get `gog:slug:` keys and their product id (§5.2). `total` can exceed the games delivered, so no "N of M" is shown. A game sold inside a pack points at the pack's page, shared with other games: a store path that rows of one delivery share gives `gog:product:<id>` keys instead, with the row's title and cover as the preview, never fetched (§5.2). Some pages no longer exist and redirect to `https://www.gog.com/games`: every GOG row keeps its title and cover as its fallback preview for them. The row's playtime `stats` are keyed by the user's Galaxy id and are not kept |
| `gog-wishlist` | Server: the `gogData` JSON in the public `gog.com/u/<user>/wishlist` page (page 1, `totalPages`, the user's numeric id), then `gog.com/public_wishlist/<id>/search?mediaType=0&page=N&sortBy=date_added` for the later pages, the JSON GOG's own wishlist page calls (measurements/G1.md §2) | delivery order (date added) | 100 per page. Each row gives `id` (the product id) and `slug`. Otherwise as `gog-library`. If the later pages fail, show "GOG returned only 100 of N". Reading `gogData` from the page is allowed by ADR 0004 here only: the profile is public, nothing blocks the fetch, only that one JSON assignment is read, and it is the only way to the first page and to the id GOG's own JSON endpoint needs. It is no precedent for reading data embedded in other stores' pages |
| `text-file` | Browser: one Item per non-empty line, a URL or plain text, read as a multi-line paste is (§7.4) | line order | UTF-8, with or without a byte order mark, or UTF-16 with one. NUL characters after the text, which some downloads and copies pad a file with, are left out; anywhere else they mean the file isn't text. The dialog says how many Items the file holds, and suggests its name without the extension. A repeated line gives one Item (§4.3). An IMDb or Letterboxd film link shows its TMDB preview, as in an add box (§5.5.3). `config` keeps the name of the file the Source was added from |
| `csv-file` | Not built (M2). Browser: the user maps columns (URL, title, rank, tags, price) in a preview dialog | rank column, otherwise row order | A row's title is its preview until a fetched one arrives |
| `goodreads-csv` | Browser: the user uploads their Goodreads library export (My Books → Import and export → Export Library), and each shelf they pick becomes its own Source, `Goodreads: <shelf>`. The dialog lists the shelves that hold a book, each with its count, those that are already a Pile too. A refresh asks which Piles it is for (§4.8) | the shelf's position in `Bookshelves with positions`; books without one, as on the read shelf, by `Date Added`, newest first | Columns and forms in measurements/K1.md §7. The built-in shelf is `Exclusive Shelf`; `Bookshelves` holds the custom ones and `to-read`, but not `read`. Target URL `goodreads.com/book/show/<Book Id>`, never fetched. The catalog entry is found by `ISBN13`, or `ISBN` without it, and then by the Book Id (§5.5.4); the row's `Title` and `Author` show over it, and alone for a book with no match (§5.5.5). `My Rating` is the Own rating, 0 meaning unrated, and the custom shelves are the book's User tags (§4.3). `My Review`, `Spoiler`, `Private Notes` and `Owned Copies` are never stored. A file with another header, with no book, or whose last row is cut short (a partial download) is refused. NUL characters after the last row are left out, as in a `text-file`. No top-up: Goodreads retired its RSS feeds in October 2026, and the updates on a public profile are HTML behind a bot check (ADR 0004) |
| `openlibrary-shelf` | Server: `openlibrary.org/people/<user>/books/<shelf>.json?page=N`, a shelf of a public reading log, every page (measurements/K1.md §6), through Open Library's queue (§12.4). `<shelf>` is `want-to-read`, `currently-reading` or `already-read` | delivery order (`logged_date`, newest first) | 100 per page, 3 to 11 s each, at most 50 pages *(default)*. The user enters a username or the URL of the person's page, and ticks the shelves; each becomes its own Source, `Open Library <shelf>: <user>`. Target URL `openlibrary.org/works/<OL…W>`, which names the catalog entry (§5.5.4). The row's title, authors, year and cover are its fallback preview. `logged_date` is `addedToSourceAt`. A private log and an unknown user each have their own message. An empty shelf (`numFound` 0) empties its Pile. When a later page fails or comes empty, there are more pages than are read, fewer books come than `numFound` says, or a book leaves the shelf while it is read, what came tops the Pile up (§4.3) with "Open Library returned only N of M books", so nothing is removed |
| `epic-library` | Not built (M4). Browser: the user uploads the JSON list that Legendary, an open-source Epic client, writes on their own machine | delivery order | Epic has no public profile to read. What identifies its Items, and whether they get catalog entries, is for the M3 spike to settle |
| `imdb-csv` | Browser: the user uploads the CSV export of their IMDb watchlist, one of their lists or their ratings; each file is its own Source. The header tells a list from the ratings, as the file's name is random; a watchlist looks like any list, so the user names it. The dialog says which kind it found, and suggests "IMDb list" or "IMDb ratings", with a number when that name is taken. `config` keeps the kind, and a refresh with the other kind is refused | a list's `Position`; the ratings in row order | Target URL `imdb.com/title/<tt-id>/`, never fetched (ADR 0004). A film's catalog entry is found by its IMDb id (§5.5.4). A TV series, or a film with no match, shows the row's title and year, which a newer export updates. `Your Rating` (1–10, 10 points each) is the Own rating and `Date Rated` its `ownRatedAt`; `IMDb Rating`, the site's average, is not used. A list's `Created`, and `Date Rated` in the ratings, is when the Item was added to the Source. A row that isn't a title's, such as a person's, is skipped. `Description`, the user's notes, is never stored. A file with another header, with no title, or whose last row is cut short is refused, though a cut in that row's last field shows only when the field is quoted. Columns in build-log/M5.md |

**The user's credentials for other services never reach sortpile**: it asks for no password, sign-in code or token, not even to pass it on. A service that needs the user's sign-in is read from a file the user makes on their own machine, which the browser parses and never sends to the server.

Undocumented endpoints (Steam `GetItems`, GOG) must fail with a clear message, never silently (ADR 0004).

## §7 UI

### §7.1 Layout

- A top bar: the logo, the **main menu**, the **Undo** and **Redo** buttons, then the Board name, the lock button ("🔓 Lock", or "🔒 Locked" while the Board is locked, §3.6), the Board's text search, whose hint reads "Search in lists ( / )", with the Board's Filter button beside it (§10.2), the compact toggle and the Show/Hide prices toggle (§5.7). While a search box holds text, this one or one of the Piles panel (§7.2), an ✕ at its end clears it. While the Board's filter is active, its chips are in a row of their own under the bar.
- **Undo and Redo** are the symbols ↶ and ↷, named "Undo" and "Redo", with the tooltips "Undo (Ctrl+Z)" and "Redo (Ctrl+Y)" (⌘ on a Mac). Each does what its shortcut does (§9), and shows with no Board open too, so that deleting the last Board can be undone. One with nothing to do is dimmed and ignores a press, but keeps the focus: it is `aria-disabled`, not `disabled`.
- In the main menu, a locked Board shows 🔒 in place of its rename and delete buttons.
- The main menu is a button, "☰ Menu" (its accessible name "Menu"), opening a panel in sections divided by a line: the Boards (switch, rename, delete, reorder), ending with "+ New board" on the dim green of the create-pile button (§7.2); the settings (theme, Store country, Preferred currencies); Backup, Restore, Sync (§17), Export and "Share board…" (§13.5); Source support (§7.11), Help (§7.9) and About; and how the person signed in (§7.10). It holds more than the Boards, hence its plain name.
- **What's new.** After an update, until the user opens the new version's notes, a small dot sits in the corner of the menu's button, whose accessible name becomes "Menu, new version". It takes no room of its own. The menu then also has "What's new in <version>", with the same dot, above Source support. It opens the project's releases page on GitHub (§12.9) in a new tab. About always has the same link, "What's new", beside the version. Opening either link removes the dot and the entry; opening only the menu or About doesn't. The last version seen is kept in `localStorage` under `sortpile.seenVersion`, once per browser, never in Settings, a Backup or the synced copy. Any other stored version counts as news, and so does having data but no stored version. A browser with no data on opening is a new user's: it stores the version and shows no dot. Where `localStorage` can't be read or written there is no dot, as it could never be cleared.
- Under it: the **Piles panel** on the left, collapsible, and the Board's Columns side by side, scrolling horizontally, each with its Lists top to bottom (§3.2). Lists are 10 px *(default)* apart, both between Columns and within one.
- Column width 338 px *(default)*: a List is as wide as its Column. Each Column is resizable like the Piles panel: a focusable separator on its right edge (labelled "Resize column" and its top List's title) widens or narrows it by dragging or with the arrow keys (Home and End jump to the limits), and a double-click returns it to the default. A dim dashed line down the separator always shows, so that it can be found without a hover, as on a phone; under the pointer or the focus the separator is a solid bar. Between 220 px *(minimum)* and 800 px *(maximum)*. The widths are **device-only**: kept in `localStorage` under `sortpile.columnWidths`, a map from Column id to width, never in Settings, a Backup or an Export, and a resize is never an operation, so undo doesn't touch it. A Column with no entry has the default. Entries of Columns that no Board has any more are dropped, so an undo that brings a Column back gives it the default.
- A Board with no Cards (whether it has Lists or not) shows a short nudge as its background: centred in the room the Board shows, behind its Lists, which paint over it, and still as the Lists are added or the Board scrolls. It is large (`--font-size-hint`) and faint (`--color-text-hint`, about 2.3:1 on the page, the one theme colour under AA): "Things you can try", then five bullets: "Import your Steam wishlist with **+ Create pile from source**", "Or paste a game's link into a List's box", "Make a few Lists: Strategy games, Games for winter…" "Drag your games into them. Lists can move too" and "Experiment with new lists, new sources, new links". It is a hint, not content: no heading, no ✕ and no setting, it takes no pointer events and lies under the Board, so every click and drag goes to the Board. It goes with the Board's first Card and comes back if its last Card goes. A locked Board (§3.6) has none.
- The Piles panel is resizable: a focusable separator on its right edge widens or narrows it by dragging or with the arrow keys (Home and End jump to the limits), and a double-click returns it to the default. Width 320 px *(default)*, between 200 px *(minimum)* and 640 px *(maximum)*, stored in `Settings.pilesPanelWidth` and never undone; the collapsed panel ignores it.
- **Phone layout.** A window at most 640 px *(default)* wide, or a touch screen at most 500 px *(default)* tall (a phone on its side), gets taller Pile rows and one scroll for all the Piles (§7.2), taller Cards (§7.3), and Columns 223 px wide by default, 66% *(default)* of the desktop's. The top bar takes a second line for what doesn't fit on the first. There Undo and Redo are each at least 44 px *(default)* wide and tall, a Board name too long for the first line is cut short with an ellipsis, and the lock button shows its padlock without the word. A Column resizes there as anywhere, and a width the user set holds in both layouts. It follows the window live. The rest is the same as on a desktop.
- **Stacked face.** Where there is little width, a Card and a Pile row show their parts under each other (§7.2, §7.3): always on a phone, and elsewhere in a Column at most 240 px *(default)* wide or a Piles panel at most 220 px *(default)* wide, a little over the minimum of each. It follows a resize live, and a drag's ghost keeps the face of what is dragged.
- **The logo** is a leaning pile with a star on top, always flat. Up to 32 px it is a drawing of its own, with wider gaps, in one colour: 16 px *(default)* in the top bar and on My pile's row (§7.2), in tomato, lighter on dark, and in the browser's tab, for the app and the landing page, where its shade follows the browser's theme and not the app's. Above 32 px it is the original drawing: in tomato with a gold star on the landing page (§7.10), and in tomato alone, on white, as the icon of a page on a phone's home screen. In the app it is decoration, with no accessible name.
- System font stack, plain CSS with custom properties, light and dark themes.

### §7.2 Piles panel

- A row's tooltip, anywhere on the row but on a part with a tooltip of its own, gives the title, then the site label, the rating and the completion time (§5.8) as on a Card, and under them where that time comes from, and why the Item has no preview when it has none (§5.4). That Item's "no preview" mark stands in the empty image's place.
- My pile's row starts with the logo (§7.1), open, closed and in search results, and is no taller for it, though in a narrow panel the open row's counts wrap a little sooner, as after a longer name. On a Pile colour (§7.7) the logo takes the row's text colour.
- A closed Pile's row shows only its name and Item count in parentheses ("Letterboxd list: Watchlist 2 (61)"), on one line: the name is cut with an ellipsis, and the count always shows. The open Pile's row adds the unplaced count, error indicator, loading progress, last refresh, and a menu (rename, refresh, settings, colour (§7.7), "Hide on this board" (below), delete Source; an Own pile's (§4.9) has rename, colour, the hiding and "Delete pile…", and My pile's only the colour and the hiding). The last refresh ("Refreshed Dec 14, 2026, 3:00 PM") is muted text; it turns a muted orange once it is more than 10 days ago *(default)* and a muted red once it is more than 30 *(default)*, on every Source's Pile, and its tooltip then gives the age in words ("Refreshed 12 days ago"). An Own pile is never refreshed, so it has none. A Letterboxd Pile's menu names its refreshes: "Add new films from the RSS feed" for the diary, and "Refresh from an export ZIP…". A text file's Pile has "Refresh from a text file…", and a Goodreads Pile "Refresh from a library export…", which asks which Piles to refresh (§4.8). An IMDb Pile has "Refresh from an IMDb export…". A Pile's header row, open or closed, drags to reorder the Piles (§8.5). "Refresh all" and automatic refresh still refresh closed Piles; their results show once the Pile is opened.
- While a Pile's Items wait for their catalog entries or previews, its open row shows a progress bar and "Loading N of M" (never an indeterminate bar, §1); the total counts the Items that waited since the bar appeared, and the bar goes when none waits. A line divides each row from the next.
- **One Pile is open at a time**. Its Items show as a compact list (image + title, and the Price at the row's right edge with its discount, §5.7) that you can drag from. A row shows a ✕ over its right edge on hover or focus (it doesn't move the Price, and never covers a warning mark or chip) that deletes the Item (§2), asking first when the Item has Cards (§4.6; Esc or a click outside dismisses the question); a row has no other actions. Clicking the open Pile's row closes it, so that no Pile is open (stored as its own value; `null` still means My pile is open).
- **Choosing the Piles that show.** Each Board has its own choice, so that a "To play" Board can show only the Piles with games. A Board shows every Pile until one is hidden, and a new Pile shows on every Board.
  - "Choose piles…", among the panel's controls, opens a checklist titled "Piles shown on To play", with every Pile, My pile included, in the panel's order. It is 280 px *(default)* wide and opens over everything, as the filters' dropdown does (§10.2). A tick takes effect at once. "Select all" and "Unselect all", above the Piles, tick or untick them all. The button says how many are hidden ("Choose piles… (3 hidden)"). Every Pile's menu has "Hide on this board" too. Each change is one operation (§9), and works on a locked Board (§3.6).
  - A hidden Pile is left out of the panel, of the search of all Piles with its filter and the fields that offers (§10.2), and of the suggestions of a List's add box (§7.4). Nothing else changes: its Cards stay on the Board, "Refresh all" and automatic refresh include it, a Card's Pile marks name it (§5.6), and what is added in a List's box goes to My pile, hidden or not.
  - When the open Pile is hidden on the Board, no Pile is open there. The stored open Pile stays, so it is open again on a Board that shows it.
  - With every Pile hidden, the panel says "Every pile is hidden on this board." and keeps its controls. With no Board open, every Pile shows and there is nothing to choose. The button is also missing while My pile is the only Pile, unless it is hidden.
- **Searching all Piles.** Once a second Pile shows, a box under the panel's "Show placed" toggle, "Search all piles…", finds the Items of every Pile shown by their title or text. A **Filter** button beside it (§10.2) finds them by their facts, and an Item must match both. While the box holds text or a filter is active, the results take the place of the Piles: the matches under each Pile's header row, in the panel's order and in each Pile's own sort, without the Piles that have none. A row does what it does in its open Pile, and an Item in two Piles shows under both. It follows "Show placed", and says how many Placed matches are hidden ("3 found · 1 placed, hidden"). The header row looks as a closed Pile's, in its Pile colour (§7.7), with how many matches it has as its count, but has no menu and doesn't drag. Up to 200 matches *(default)* all show. With more, each Pile shows its first 30 *(default)*, and a "Show all 312" button under them shows the rest of that Pile until the text or the filter changes. A click on a header row, which stays at the top while its matches scroll by, collapses the matches, or expands them. Several can be expanded at once, and all are at first. A collapsed Pile stays so while the text or the filter changes, until both are clear. Each Pile's own filter has no part in it. Neither the text nor the filter is saved. Esc in the box clears only the text, **Clear filters** only the filter, and another Pile opening, or fewer than two Piles left to show, clears both; hiding the open Pile, or a Board that hides it, clears neither. With both clear, the Piles come back as they were, the open one with its own search and filter.
- "Show placed" toggle, off by default. A Placed row (§3.4) shows dimmed and can't be dragged. Clicking it scrolls the Board to the Card that places it (its own or its Duplicate's), focuses it and highlights it with a thick accent outline and a tinted background, with no animation (§1), until the next click elsewhere, Esc, or the focus going to another Card or row. The Board's search, and its filter, is cleared when it hides that Card.
- **Focus.** A row takes the focus, as a Card does, by a click, Tab or the keys of §7.5, which move it to the Board. A Placed row takes it too, but doesn't move (§3.4).
- **Highlight.** The focused Card or row, on which those keys act, has the thick accent outline and tinted background of a found Card, with no animation (§1). A Card with a colour (§7.7) keeps it, text included, and has only the outline, which on a custom colour is the black or white of the Card's text, as the accent could vanish into it, with a thin band of the Card's colour around it, as black or white could vanish into the List. The highlight shows after a click too, and stays while a popup asks which List the Card or row goes to (§7.5), although the focus is in the popup. Only one Card or row shows it at a time.
- A "Piles" title bar across the top of the panel, on a grey background of its own: a click anywhere on it collapses the panel to a narrow strip, and a click anywhere on the strip opens it again.
- **Stacked** (§7.1), on a phone or in a narrow panel, a row has three rows of its own, each as wide as the row: the picture (cut to 3:1 *(default)*, so that more Items show), the title (cut with an ellipsis after two lines, as a Card's), then the Price with its discount, after any warning mark or chip. An Item with no picture has no picture row.
- **On a phone** (§7.1) a row is also at least 44 px *(default)* tall, enough for a finger. The open Pile shows all its Items, and the Piles scroll as one between the panel's controls, which stay. The open Pile's header stays at the top while its Items scroll by, so that a tap closes it from anywhere in it and the Piles under it come up. A Pile that opens or closes stays in view.
- At the bottom, on a dim green background, "+ New pile" and under it "+ Create pile from source", which opens the Add Source dialog. "+ New pile" turns into a field for the name of a new Own pile (§4.9). Enter makes the Pile, opens it, ends a search of all Piles, and puts the focus in its add box. Esc, an empty name, or leaving the field makes nothing.
- **Deleting an Own pile.** An empty one goes at once, as undo brings it back. One with Items asks first, in a dialog: **Cancel**, which has the focus, "Move 12 Items to My pile", or "Delete 12 Items and 3 Cards". The second number is of the Cards on all Boards, and the Items that a Source delivers too aren't counted, as they only leave the Pile. The focus then goes to the Pile that took its place, or to the last one, or with every other Pile hidden to "Choose piles…".
- The open Pile's tools: its search box, **Filter** button (§10.2) and sort (§10.4), then, while a filter is active, its chips and how many Items show ("3 of 8 shown", out of those that show without the filter and the search).

### §7.3 Card face

- **Normal**, left to right: a `#N` Rank-on-list badge; a small image when there is one (lazy-loaded, `loading="lazy"`, fixed aspect ratio so nothing jumps); the title (the override if set, cut with an ellipsis after two lines, its full text in a tooltip) over a line with the Pile marks (§5.6), a small site label naming the Target URL's site, whatever the preview comes from (a known service's name for the keys of §5.2, otherwise the host without `www.`), a book's authors (the first and "and N others" when there are more than two) and its year (`Goodreads · Frank Herbert · 1965 · ★ 87`), the rating if any, the completion time if any (§5.8: `Steam · ★ 93 · 73 h`), whose tooltip and accessible name give IGDB's three times and the number of submissions, or "Your time" for a typed one, and a note icon when there is a note; then, on the right, the Price if there is one and prices are shown (§5.7), with its discount (`−40%`) under it. Clicking the title opens the Target URL in a new tab. A Plain-text Item shows its text.
- **Compact** (per Board): one line: the badge, the title, ⧉ when the Item is on the Board twice (§5.6), and the final Price on the right, without the discount. On a phone (§7.1) it is 50% *(default)* taller, still one line, so that a finger can grab it.
- **Normal, stacked** (§7.1), on a phone or in a narrow Column: two columns. The badge has the first to itself; the second holds, under each other and each as wide as the column, the image (cut to 3:1 *(default)*, as a Pile row's), the title, the line of Pile marks, site label, rating, completion time and note icon, and the Price with its discount beside it. A part the Card doesn't have takes no row.
- **A bare Letterboxd, Goodreads or IMDb Item** (its Target URL is a film, book or title page of that site, and it has no preview, no manual preview and no catalog entry) shows "Fetching preview…", in the warning chip's place and as plain dim text, while its catalog lookup is queued, under way or waiting to be asked again (§12.2). Once the lookup has no answer left to wait for, it shows a small warning chip, on the Card and on the Pile row, with an accessible name. Its tooltip, and a line in the Item editor, read: "Letterboxd pages can't be read, so this film is looked up on Wikidata, which doesn't know this link. Paste the film's IMDb or TMDB link instead, or set a manual preview." For Goodreads: "Goodreads pages can't be read, so this book is looked up on Open Library, which has no match for this link. Paste the book's Open Library link instead, or set a manual preview." For IMDb: "IMDb pages can't be read, so this title is looked up on TMDB, which has no film for this link. It may be a TV series or an episode. Paste the title's TMDB link instead, or set a manual preview." Pages aren't scraped (ADR 0004); Items from Letterboxd and IMDb Sources have their row's preview, so in practice only hand-added Items whose link has no match (§5.5.4) show it.
- **A Manual price** shows a small pencil icon before it, with the tooltip "Your price". When there is also a fetched Price, it shows under the Manual price, struck through and muted, with the tooltip "Fetched: <price> (<date>)" (the normal face only).

### §7.4 Adding by hand

- An "add card" box at the bottom of every List, and one at the top of every Own pile, My pile included. Both read "Paste a link or write something…" until typed in.
- Enter adds. Shift+Enter adds a new line.
- Ctrl+Enter (Cmd+Enter on macOS) in a List's box adds the same way, then opens the Card editor on the new Card, so that its details can be filled in at once. It opens the editor only when the add made exactly one new Card; for several lines, or a line that is already on this Board (below), it does what Enter does. In an Own pile's box it does what Enter does, as a Pile row has no editor. The Card stays whether the editor is saved or cancelled, the focus goes back to the box when it closes, and the add and the edit are two operations (§9).
- **Suggestions.** While a List's box has the focus and holds one line of plain text, a dropdown shows the Items of every Pile the Board shows that the search of all Piles (§7.2) finds for it without a filter, under each Pile's name and count, in the same order. A link or several lines get none, and neither does an Own pile's box.
  - Nothing is selected at first, so Enter still adds the text as a new Item. ↓ and ↑ select a suggestion, and past either end none. Enter on the selected one, or a click on any, puts that Item on the List, at its end, as one operation and with no new Item; the box is emptied and keeps the focus. Ctrl+Enter also opens the new Card's editor.
  - An Item Placed on this Board (§3.4) shows too, dimmed, with the List that holds it ("in Wishlist"), whatever "Show placed" says. Picking it asks the question below, and **Move it here** moves its Card to the List's end.
  - Esc closes the dropdown and keeps the text, until the text changes; with no dropdown, Esc empties the box.
  - It opens below the box, or above it when it doesn't fit below and there is more room above, over everything, and is at most 320 px *(default)* tall. It is as wide as the box and in line with it, but shows whole when the box is partly out of the window. On a phone (§7.1) a row is at least 44 px *(default)* tall and its title takes up to two lines. At most 50 rows show *(default)*, with a line saying so when more match.
- Pasting or typing several lines creates one Item per line. Each line is a URL (it starts with `http(s)://`) or plain text.
- A URL line takes the Type its domain implies (§5.5.1): a Letterboxd link is a film, a Steam link a game, a Goodreads link a book. An IMDb or Letterboxd film link shows its TMDB preview, and a Goodreads book link its Open Library one, once its catalog entry is found (§5.5.3); a Letterboxd, IMDb or Goodreads link with none gets no title or image, as its page can't be read (§7.3).
- Items from a List's box go to My pile and get a Card on that List. Items from an Own pile's box go to that Pile and get no Card.
- A line whose URL is already an Item's Target URL still creates a new Item: a Duplicate (§5.6), in the Pile the line goes to.
- In a List's box, a line whose new Item is Placed on this Board already, through a Duplicate's Card, gets no second Card. An inline question under the box (not a dialog) reads "Tiny Bookshop is already on this Board, in Wishlist." with **Keep it there** and **Move it here**; for several such lines, one question covers them all ("3 of these are already on this Board"). Esc keeps them where they are. The other lines get their Cards at once. The add is one operation and **Move it here** a second (§9), so the first undo puts the moved Cards back and the next takes the add back.

### §7.5 Keyboard

| Key | Action |
|---|---|
| Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z) | Undo / redo |
| `/` | Focus the Board's text search |
| Enter | Submit an add box; on a focused Card, open the Card editor |
| Ctrl+Enter | In a List's add box, add and open the new Card's editor (§7.4) |
| ↓ / ↑ | In a List's add box, select one of its suggestions (§7.4) |
| Space | Check or uncheck the focused Card (§7.8) |
| `?` | Open Help (§7.9), outside a text field |
| Esc | Cancel editing, a drag, or a dialog; close an add box's suggestions (§7.4) |
| Delete | Move the focused Card back to its Pile (§3.3) |
| Ctrl+Delete | Delete the focused Card's Item from every Board and Pile (§3.3) |
| ↑ / ↓, or W / S | On a focused Card or Pile row, move the focus to the one above / below (below, "Moving Cards") |
| ← / →, or A / D | Move the focused Card to the end of a List in the Column on that side; → puts a focused Pile Item on a List of the first Column |
| Shift+↑ / Shift+↓, or Shift+W / Shift+S | Move the focused Card up / down within its List |
| Shift+← / Shift+→, or Shift+A / Shift+D | Move only the focus, to the Column on that side, or between the first Column and the open Pile |
| Alt+↑ / Alt+↓ | On a Board's name in the main menu, move the Board up / down |
| Alt+↑ / Alt+↓ | On a Pile's name in the Piles panel, move the Pile up / down |
| Alt+← / Alt+→ | In a List's header, move the List left / right: a List alone in its Column moves its Column; a stacked List moves out into a new Column of its own on that side |
| Alt+↑ / Alt+↓ | In a List's header, move the List up / down within its Column |

On macOS, Cmd does what Ctrl does in every shortcut above.

**Moving Cards.** The arrow keys, and W, A, S and D as their twins, act on the focused Card or Pile row, a row of the search of all Piles (§7.2) included. Shift swaps what they do: ↑/↓ move the focus and ←/→ the Card, and with Shift the reverse.

- ↑/↓ go from the last Card of a List to the first of the next open List of its Column that shows one, and back. In the search of all Piles they go from Pile to Pile.
- ←/→ move the Card to the end of a List in the Column beside its own. A Pile Item goes, with → only, to the Board's first Column. With no Column on that side, nothing happens. A collapsed List takes the Card and stays collapsed (§8.3). A key held down moves only one.
- When that Column holds several Lists, a popup beside the Card or row, headed "Move to", names them, top to bottom. While it is open the page behind it is dimmed, as behind a dialog. ↑/↓ or W/S and Enter pick one, 1 to 9 pick by position, and so does a click or a tap. Esc, Tab or a click outside cancels and gives the focus back; the click does nothing to what is under it. An undo, or any other change to the Boards while it is open, cancels it too.
- After such a move, the next Card or row where the moved one was takes the focus, or the previous one when it was the last, so that a Pile can be sorted by pressing → again and again. A Placed row is passed over while one that isn't follows. When none is left, the List's title or the Pile's name takes it.
- Shift+↑/↓ move the Card past the next one shown, whatever the search and the filter hide in between, and it keeps the focus. They do nothing on a Pile row, as a Pile's order comes from its Source.
- Shift+←/→ skip a Column that shows no Card, and take the Card or row nearest in height.
- Each move is one operation (§9). A focused Card that an undo or a redo moves keeps the focus.
- These keys are ignored while typing, in a dialog, during a drag, with Ctrl, Cmd or Alt held, and on a control with its own use for them. On a locked Board (§3.6) they move only the focus.

### §7.6 List header

- Left to right: a toggle (▾ / ▸), the List's title with its Card count in parentheses right beside it ("RPGs (10)"), and, right-aligned before the List menu, its **List total**: one amount per currency, joined with " + " ("RPGs (10)        35,99 € + 120,00 lei").
- **Collapsing.** A click on the header's empty space (anywhere but the title, which renames, and its buttons) collapses the List to its header, and a click there opens it again. The toggle is a focusable button that does the same from the keyboard, labelled "Collapse list" or "Expand list", with `aria-expanded`. A collapsed List shows its header alone, count and total included, and renders none of its Cards, nor its add box. A List shrunk to its header by its Column (§7.12) looks the same, and its toggle and header click open it.
- Which Lists are collapsed is **device-only**, like a Column's width (§7.1): kept in `localStorage` under `sortpile.collapsedLists`, a list of List ids, never in Settings, a Backup or an Export, and never undone. Ids of Lists that no longer exist are dropped on load.
- When the app must show a Card in a collapsed or shrunk List (a Placed row's click, §7.2; a Card added by the List's add box), it opens that List first, then scrolls to the Card.
- The count counts every Card the List shows, priced or not, Checked or not. The total adds exactly the Price each of those Cards shows (§5.7: the Manual price when there is one, a stale or other-country Price too, a zero Price too), and nothing for a Card that shows none (a Plain-text Item, or an Item with no Manual price whose Piles don't include prices) or for a Checked Card (§7.8). When a Checked Card's Price is left out, the total's tooltip says how many ("2 Checked Cards not counted").
- When every Card with a shown Price is Checked, the total is a single zero amount ("0,00 lei"), with that tooltip. Its currency is the first, in the order below, among the Prices left out.
- Each amount is formatted as a Card's Price is (§5.7.1), except that a total of zero shows as an amount (`0,00 lei`), not "Free": the total answers "how much would these Cards cost".
- The currencies come in a fixed order: the Store country's currency first, then the others by currency code.
- When the search or the Board's filter (§10.3) hides some of the List's Cards, the count and the total cover only the Cards shown, and the count reads "(3/10)", with the tooltip "Total of the 3 of 10 Cards the search shows", which names what hides the others there: "the search shows", "the filters show" or "the search and the filters show". When they hide them all, the header shows "(0/10)" and no total. An empty List shows "(0)".
- No Card with a shown Price, no total. Show/Hide prices (§5.7.7) hides the total and keeps the count. Compact (§7.3) doesn't change the header.
- Only the title may be cut, with an ellipsis at its end and its full text in a tooltip; the count stays right after the visible title ("A long title that gets… (10)"), and the total is never cut. The title gives way first; when even the count and the total don't fit beside a cut title, the header wraps onto another line, the count staying with the title.
- The **List menu** holds, in this order, the moves within the Board ("Move up", "Move down", "Move to own column"), "Move to another board…" (§3.2), **Colour…** (§7.7) and "Delete list". A move shows only when it applies.

### §7.7 Card colour, List colour and Pile colour

- A Card may have a background colour, the **Card colour**. It belongs to the Card, like its note, so the same Item can have another colour, or none, on another Board. Pile rows never show it.
- The Card editor's Card section, above the Item's, has a picker: **None**, then seven muted presets as swatches (red, orange, yellow, green, teal, blue, purple), then **Custom**, the browser's own colour input (`<input type="color">`, no UI kit). Each swatch is a radio button with the colour's name as its accessible name. Save applies the colour with the rest, as one operation. Gray isn't a preset, because a grey Card is a Checked one (§7.8); a Card stored with the former gray preset has no colour.
- A picked colour shows on the Card at once, before it is saved: Save keeps it, and Cancel or Esc brings the old one back. The preview is no operation, so it leaves nothing to undo. While it lasts the page behind the dialog isn't dimmed, and the dialog opens beside the Card's List when it would cover it and there is room. A double-click on a choice (None, a swatch, Custom) picks it, then saves and closes as the Save button does, with the same checks.
- The presets are named constants in `core` and stored by name. Each has a light and a dark value (a `light-dark()` token pair, §7.1), muted so that a coloured Card doesn't stand out much, and both the text colour and the muted text colour meet WCAG AA on each (§14.4), checked by a test. A custom colour is stored as `#rrggbb` and looks the same in both themes.
- On a custom colour, every text and icon of the Card (the title, the site label, the rating, the badge, the Price, the discount) is black or white, whichever has the higher contrast with it, because no grey can be guaranteed to read on any colour.
- The colour fills the whole Card, in the normal and the compact face (§7.3). The drag ghost copies it. The focused Card keeps it under its outline (§7.2). The tinted background of a Card a Placed row found (§7.2) replaces it while it lasts, and the grey of a Checked Card (§7.8) while it is Checked.
- A Card with no colour renders as before; a coloured one adds only a class (a preset) or a custom property (a custom colour), so that the performance budget (§14.1) holds.
- A List may have a colour too, the **List colour**: the same choices, from the same picker, in a dialog that **Colour…** in the List menu opens, with the same preview and double-click. Save is one operation. Its presets are 10% darker than the Card's *(default)*, in both themes and in the picker's swatches, and the text colour meets WCAG AA on each, checked by a test; a custom colour is used as picked. It fills the whole List, its header included, except the add box, which keeps the plain surface as the Cards do, and shows on a dragged List's ghost. It never changes its Cards: one without a Card colour keeps the plain surface. On a custom colour the header's text and icons are black or white, by the same rule.
- A Pile may have a colour as well, the **Pile colour**, My pile included: the List colour's choices, presets and dialog, which **Colour…** in the Pile menu opens. It fills the Pile's header row, open, closed or in the results of the search of all Piles (§7.2), and shows on the dragged Pile's ghost; the Pile's Items stay plain. The text and the muted text of the counts meet WCAG AA on each preset, checked by a test, and on a custom colour the row's text and icons are black or white. The Pile's marks on Cards take a stronger shade of it (§5.6). It is saved in Settings by Pile id, as one operation, and a deleted Pile's goes with it.

### §7.8 Checked

- A Card can be **Checked**, for an Item bought, watched or played. It belongs to the Card, like its colour.
- Hovering over a Card, or focusing it, replaces its `#N` badge with a box, ticked when the Card is Checked; clicking it checks or unchecks the Card, and so does Space on a focused Card. Otherwise every Card shows its badge, Checked or not. The badge itself is the checkbox (`role="checkbox"`, its `aria-checked` set), restyled on hover, so that the Board gets no extra element per Card (§14.1). Its tooltip says only what it does: "Click or press Space to check off", or "… to uncheck".
- A Checked Card has a grey background (`--color-card-checked`), and all its text is struck through and dimmer than muted text (`--color-text-checked`): lighter in the light theme, darker in the dark one. Both hold in the normal and the compact face, and in place of any Card colour (§7.7), which the Card keeps and shows again when unchecked. A Checked Card should recede more than read well, so this text is exempt from the AA contrast of §14.4.
- A Checked Card's Price leaves the List total (§7.6). Each check or uncheck is one operation (§9).

### §7.9 Help

- **Help**, in the main menu between Source support and About, opens a dialog listing every keyboard shortcut (§7.5) and the ways of adding and editing Cards: Enter, Shift+Enter and Ctrl+Enter in an add box, pasting several lines, picking a suggestion (§7.4), moving Cards with the keyboard (§7.5) and with a finger (§8.11), double-click to edit, double-click on a colour to save it (§7.7), click and Ctrl+click on a Card's `<` (§3.3) and the checkbox (§7.8). `?` outside a text field opens it too.
- The list is one data module in `web`, which the dialog renders. On macOS it shows ⌘ where it shows Ctrl elsewhere.

### §7.10 Landing page

1. Someone who hasn't signed in (§12.7) sees the landing page at `/`. Anyone can open it at `/welcome`, and About links to it.
2. It starts with the logo, large (§7.1), says in a few words what sortpile does, shows one picture of a Board, and offers **Sign in through Steam**, with Steam's own button, and **I have a password**, a small form. It shows only the ways in that are on (§12.7); with the password alone, the form is open from the start.
3. It says where the data lives: Boards stay in this browser, signing in again opens them, and signing in elsewhere doesn't bring them along; a Backup or Sync (§17) does. It also says what the server keeps of a shared Board (§13.5.3).
4. It says what the server does with a Steam id, as Steam's Web API terms ask for a privacy policy, that sortpile isn't affiliated with Valve, and carries TMDB's attribution (§1.3). It says how long the session's cookie lasts (§12.7), and that pictures load straight from the sites that host them, which see the visitor's IP address and may set cookies of their own. It links to the project on GitHub, as About does.
5. It is a static page with no script and its own small stylesheet, so it loads nothing of the app.
6. In the app, the main menu says how the person signed in and offers **Sign out**. The Steam Sources' profile field starts with the signed-in steamID64, which can be replaced. When the session has ended, the app says so once, with a link to sign in again, and everything that needs no server keeps working.

### §7.11 Source support

- **Source support**, in the main menu just above Help, opens a dialog listing what each Source can do, grouped as Games (Steam, GOG, IGDB, Humble and Fanatical), Films (Letterboxd, IMDb, TMDB), Books (Goodreads, Open Library) and Other sites and text (any other link, plain text, text and CSV files).
- For each Source it marks the actions that apply to it: import a library, a wishlist, a watchlist, lists, a diary or shelves, paste a link (preview, Price, catalog match) and import a file. Each is supported, partly supported or not supported, with a short note saying how when it isn't wholly supported, such as an IMDb TV series showing no preview or a Letterboxd film Wikidata doesn't know (§5.5.4).
- The list says what the code does, and is one data module in `web`, which the dialog renders; a change to a Source's support changes its entry there.

### §7.12 Columns

A Board's Lists sit in Columns (§3.2), side by side; a Column stacks one or more Lists top to bottom. A List moves into another Column by dragging its header (§8.5), and out of its Column to one of its own by dragging, from its menu or with Alt+arrows (§3.2, §7.5); making room in a full Column is up to the user, by moving its Lists. A Column is as tall as the Board, and its Lists share that height as the Piles panel shares its own: each open List scrolls its own Cards, and the Column itself never scrolls. The rule:

1. Every List shows its header.
2. An open List gets room for its Cards up to a minimum of about 3 compact Cards, 96 px *(default)*, or 1.5 times that on a phone, whose compact Cards are taller (§7.3). A List needing less takes only what it needs.
3. The height to spare is shared equally among the open Lists that need more, each up to what it needs, and each scrolls past its share.
4. When the open Lists can't each have their minimum, the lowest shrink first, each down to its header alone; the top List shrinks last. A List left less room than one compact Card, 32 px *(default)* (1.5 times that on a phone), shrinks to its header rather than show a sliver.
5. A List shrunk to its header by this rule shows its header as a collapsed one does (§7.6), but it isn't stored as collapsed, and it opens again by itself when there is room.
6. A List the app had to show a Card in (§7.6), or that its header opened, shrinks after all the others in its Column, the top List included, until the app shows a Card in another List.
7. A Column of one List works as a lone List always did: as tall as its Cards, at most the Board's height.

A collapsed List takes its header alone, and gives the rest to the others. Should even the headers not fit, the Board scrolls down rather than hide a List.

The Columns are measured only on load, on a resize of the window or of a Column, and when a List's header, Cards, add box or collapsed state change its height; never during a drag (§8.8), when such a change waits for the drag to end.

## §8 Drag

1. Our own module on pointer events (ADR 0005), in `packages/web/src/drag/`, with no library.
2. A drag starts after the pointer moves 5 px *(default)* with the button held, so clicks still work. A finger starts one by resting (item 11). The ghost is a lightweight copy of the Card, positioned with `transform`, and it has `pointer-events: none`. Calling this out because the predecessor's ghost stole clicks.
3. Drop targets: positions between Cards in any List of the Board. A thin line, the **drop indicator**, shows the insertion point. A collapsed or shrunk List (§7.6, §7.12) is a target too, its header included: a Card dropped on it goes to the end of the List, and the List stays collapsed.
4. Sources of a drag: Cards in Lists, and the open Pile's rows of Items that aren't Placed (§3.4). Dropping a Pile Item creates a Card.
5. List headers drag Lists, with the same module, the ghost being the header. A List drops above or below a List of any Column, its own included, and the drop indicator runs across that Column; or, with the pointer within 40 px *(default)* of a Column's left or right side (at most a quarter of its width), or between Columns, it drops between them as a Column of its own, and the indicator runs between them. A List alone in its Column takes its Column along. Each drop is one `moveList` (or `moveColumn`), undone in one step; a drop where the List already was changes nothing. A Pile's header row drags the Pile the same way, up or down among the Piles of the panel, once two show; each drop is one `reorderPiles`. Dropped past another Pile, or moved with Alt+↑/↓, it lands right past it in the order of all Piles, so it passes no hidden Pile (§7.2) beyond that one.
6. Auto-scroll: the Board scrolls horizontally, and a List scrolls vertically (as do the Piles on a phone, §7.2, while a Pile is dragged), when the pointer is within 40 px *(default)* of an edge.
7. Esc or a drop outside every target cancels, and nothing changes.
8. A drag in progress must not re-render the Lists. Only the ghost and the indicator move.
9. While a List is sorted (§10.5), reordering within it is disabled with a hint, and a Card dropped into it lands where the sort puts it.
10. What can be dragged says so on hover: a Card, a Pile row that isn't Placed, and a List while its header is hovered get a slightly darker background (lighter in the dark theme; on a custom Card, List or Pile colour, moved towards its text's black or white), over whatever colour it has, with no transition (§1). A List's tint stays behind its Cards, which tint only when hovered themselves. A button shown on hover over that tint (a Card's `<` or ✕, a Pile row's ✕) takes the tint too, and a border in its own text colour, faded. A Pile's header row tints as a whole, its menu's button included, which has its own highlight too when hovered itself; the name has none of its own. Cards, Pile rows, List headers and the Piles' header rows show the grab cursor; links and buttons in them keep the pointing hand, except a Pile's name, which fills its header row. While a drag lasts, the cursor is the grabbing hand everywhere. While the open Board is locked (§3.6), its Cards and Lists and the Pile rows don't drag, so they have neither the tint nor the grab cursor.
11. **On a touch screen**, a finger that rests 150 ms *(default)* on what can be dragged, wandering less than 10 px *(default)*, picks it up, and the ghost shows. A finger that moves sooner scrolls. What happens next depends on how it lets go:
    - **Without having moved**, it is a slow tap: it opens a link or presses a button as any tap does, moves nothing, and nothing auto-scrolls meanwhile.
    - **A flick**, for a Card or a Pile Item only: over its last 80 ms *(default)* the finger went sideways at 0.5 px/ms *(default)* or more on average, and at least twice *(default)* as far sideways as up or down. Whatever is under the finger, the Card goes to the end of a List in the Column on that side, by the rules and with the popup of ←/→ (§7.5). A Pile Item, flicked to the right, goes to the leftmost Column that shows whole or, when none does, to the one that shows most. With no Column on that side, or none in view for a Pile Item, or a Pile Item flicked to the left, nothing changes. It is one operation (§9), and the Board stays where it was scrolled: auto-scroll waits while the finger moves sideways, by 5 px *(default)* or more over those 80 ms. The focus stays where it was, unless the popup took it.
    - **Otherwise**, it is a drop, as with a mouse. So a drag that slows down before the release is a drop.

## §9 Undo and redo

1. Every operation that changes Boards, Lists, Cards, Items, Sources or Own piles goes through one `apply(operation)` function in `core`. Each operation records what it needs to undo itself.
2. Undo/redo history covers the current session, up to 200 operations *(default)*. Fetches are not operations, but the changes a refresh makes are one operation, so a refresh can be undone. Settings that only choose what to show (the active Board, the theme, the open Pile, a Pile's sort and filter, the Piles panel's state) are not operations either: they are stored at once but never undone.
3. A multi-line paste, a List delete, a Source delete, an Own pile's delete with what becomes of its Items, and a page added from outside with its Card and its new List (§18.3) are each one operation.

## §10 Filtering and sorting

### §10.1 Fields

- **origin**: current Pile, original Source
- **Type**, **site**
- **source rank**, **date added to Source**, **Rank on list**
- **rating**, **release date**
- **store facts** (§5.1), of Steam games: **platform**, **Steam Deck compatibility**, **VR-only**, **VR supported** (optional or required), **has a demo**, **Early Access**, **coming soon** (offered as its opposite, **Released**), **kind of product**
- **discount**: from the Price, whether it has an `originalAmount` (§5.7) and how much it is off
- **Own rating** and **Liked**, by Source: from `origins` (§2, §6). The Letterboxd kinds bring both, and `goodreads-csv` and `imdb-csv` the Own rating. An Item without one is unrated, which a range like "4 stars or more" leaves out
- **Placed** (on this Board), **Orphan**
- **Provider tags**, **User tags** (the Item's own and its Sources', §4.3)
- **text**: matches the title, title override, note and text

### §10.2 Controls

The first filters are six yes-or-no fields: **Released**, **Has demo**, **Early Access**, **VR supported**, **VR only** and **On sale** (V6 to V9).

- A **Filter** button beside a search box opens a dropdown with one row per field: its name, how many Items there have it, and a segmented control with three states, **Off** / **Include** / **Exclude**, of which one is always chosen. The button shows the number of active filters. Opening it puts the focus on the first control, whose arrow keys choose a state; Esc or a click outside closes it.
- Include shows only the Items known to have the field. Exclude hides only the Items known to have it. So an Item with no data for a field is hidden by Include and kept by Exclude.
- **On sale** means a discount on the Price the Item shows (§5.7), whether or not the Board shows prices; without a Price it is unknown. **Released** is the opposite of the store fact coming soon.
- An Item must pass every active filter, and the search beside the button.
- A field shows only when at least one Item there has data for it, or while it is active. With no field to show, there is no button. On a Pile, that counts all its Items, Placed ones included; on a Board, the Items of all its Cards; beside the search of all Piles, the Items of every Pile shown, each once.
- Active filters show as chips ("Has demo", "Not: Released") while the dropdown is closed too. A click on a chip turns that filter off.
- **Clear filters**, in the dropdown and after the chips, sets every filter there to Off at once, which brings back the unfiltered Items in their order. It leaves the search and the sort alone, and shows only while a filter is active.

For the fields still to come, which have several values or a range:

- Included values within one field are combined with OR. Different fields are combined with AND.
- Ranges (rating, dates, ranks) use min/max inputs.

### §10.3 Levels

- **Board filter**: the Board's, beside its search. It hides Cards in every List, whose headers' counts and List totals (§7.6) cover the Cards shown. A hidden Card keeps its Rank on list, and a Card dropped or added lands as it does under a search. It is on the Board's record, so a change to it is an operation, which can be undone (§9). The arrow keys pass through Include on the way to Exclude, so what they change in one visit to a field is undone in one step.
- **List filter**: a List shows the Cards that pass the Board filter AND its own filter. Its header's count and List total (§7.6) cover the Cards it shows.
- **Pile filter**: the open Pile's, beside its search box. Kept in Settings by Pile id, like its sort (§10.4), and gone with its Source.
- **Filter of all Piles**: beside the search of all Piles (§7.2). It shows the matches of every Pile the Board shows, with or without a search text, and leaves out each Pile's own filter. It isn't saved, and clears when another Pile opens.

The text searches (§10.1) aren't saved. An open Pile's clears when another Pile opens.

List filters come later, and with them a "reset all" that clears the Board's filter and its Lists'. The filter of a Board, a List or a Pile is saved with it and survives reloads. Named views are an idea for later.

### §10.4 Sorting

Every Pile, List and Board has an **Initial order** (Pile order, Rank on list, the user's arrangement of Columns and their Lists). Any sort is a temporary view of that order and is saved with its Pile, List or Board. A Pile's sort is saved in Settings by Pile id (a Source's sort goes when the Source is deleted), and until V it is Title A–Z, Title Z–A, or Pile order (no sort). **Reset** returns to the Initial order.

- A Pile or a List sorts its Items by any field in §10.1, ascending or descending.
- **Sorting a Board rearranges its Columns**, not the Cards in them: by their top List's title, number of Cards, or dominant Type. The order of the Lists inside each Column stays.

### §10.5 Sorting and dragging

- While a List is sorted, reordering within it is disabled with the hint "Reset sort to reorder", and a Card dropped into it lands where the sort puts it.
- **Keep this order** turns the sorted order into the new Rank on list (one undoable operation) and clears the sort.
- The same rules apply to a sorted Board and List dragging.

## §11 Storage, Backup, Export

1. A `Storage` interface in `core`. One implementation is in memory, for tests. The other is in `web` on IndexedDB through the `idb` wrapper. Each operation is written through at once, and there is no save button.
2. On first run the app calls `navigator.storage.persist()`. If the browser refuses, the About panel says so, with advice to make regular Backups.
3. A `schemaVersion` is stored, and migrations run on load.
4. **Backup**: download all data as one JSON file (`sortpile-backup-YYYY-MM-DD.json`) with `schemaVersion`. **Restore** replaces all data after a confirmation. It runs migrations when the backup is older and refuses a newer `schemaVersion`. An Item whose Own pile the Backup doesn't hold goes to My pile.
5. **Export** of the active Board:
   - The Lists come in reading order (§3.2). Columns are layout, not content, so an Export doesn't show them.
   - **Markdown**: `# Board`, `## List`, then `- [Title](target URL) — note` (plain text without a link), struck through for a Checked Card (`- ~~[Title](target URL) — note~~`);
   - **Text**: the same without markdown syntax, with `✓ ` before a Checked Card's title;
   - **CSV**: not built.

   Exports cannot be restored.

## §12 Server

1. Node + TypeScript with **Hono** (`packages/server`). It serves the built web app and `/api/*`. In development, Vite proxies `/api` to it.
2. **Endpoints** (shapes in `core/api`):
   - `GET /api/session` → `{ access: "open" | "steam" | "password", steamId? }`: how the person got in (§12.7), `open` while access control is off. Never cached
   - `GET /api/steam/resolve?profile=` → `{ steamId, personaName? }` (`personaName` only with `STEAM_API_KEY`)
   - `GET /api/steam/wishlist?steamId=` → `{ items: [{ appid, priority, addedAt }] }`. An empty public wishlist gives no items, so a refresh empties its Pile; Steam tells it from a private one only by its `x-eresult: 1` header. A private one answers 404, and the Pile is left as it was.
   - Failures of the Source endpoints answer `{ error }`, a message the web app shows as is (§4.7)
   - `GET /api/steam/library?steamId=` → `{ items: [{ appid }] }`
   - `POST /api/previews` `{ urls: string[], country? }` (at most 500 *(default)* URLs; `country` is the Store country, §5.7) → `{ previews: Record<url, Preview | { error, retryLater? }> }`. `retryLater` marks a URL the server was too busy to fetch this time; it isn't cached.
   - `GET /api/letterboxd/diary?user=` → `{ items: [{ title, year, url, watchedAt, tmdbId? }] }`, the diary entries of the user's RSS feed. Not cached: it's user data.
   - `POST /api/catalog/match` `{ queries: ({ title, year } | { imdbId } | { letterboxdSlug } | { boxdCode } | { steamAppId } | { gogProductId } | { isbn, goodreadsId? } | { goodreadsId } | { openLibraryId })[] }` → `{ matches }` in request order: a catalog entry, `null` for no match, or `{ error, retryLater? }` (exact-match lookups, §5.5.4). An ISBN is sent in either form and read as an ISBN-13; one with a wrong check digit is refused, and the web app never sends it. `openLibraryId` is a work's or an edition's. A book's match also puts its preview in the metadata cache, so the preview asked for next needs no request. The web app asks a query answered `retryLater`, or one whose request failed, again in the same session after 30 s *(default)*, at most 3 times *(default)*; after that, when the app next opens or the Item changes. Cached in the metadata cache under `match:` keys (`match:tmdb:…`, `match:igdb:steam:<appid>`, `match:igdb:gog:<id>`, `match:openlibrary:isbn:<ISBN-13>`, `match:openlibrary:goodreads:<id>`, `match:openlibrary:id:<OL…M>`). IGDB's token is a Twitch app access token from `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`, kept in memory only and renewed a day *(default)* before it expires or when IGDB refuses it.
   - `POST /api/catalog/completion-times` `{ gameIds: string[] }` (at most 500 *(default)* IGDB game ids, the `id` of a catalog entry) → `{ times }` in request order: `{ hastily?, normally?, completely?, count? }` in seconds, `null` for a game with none, or `{ error, retryLater? }` (§5.8). The games that aren't cached are looked up together in one query, on IGDB's queue. The web app asks again as it does for a catalog match. Cached in the metadata cache under `times:igdb:<id>`, `null` included.
   - `POST /api/inspect` `{ url, country?, kind? }` → an inspection (§16.2), only in debug mode: mounted only while `SORTPILE_DEBUG_TOKEN` is set, and every request must carry that token in the `x-sortpile-debug-token` header, or it answers 404. `kind` picks a Source kind when the link is a profile. Never cached and never logged
   - `GET /api/gog/library?user=` and `GET /api/gog/wishlist?user=` → `{ items: [{ productId, slug, title, imageUrl? }], total? }`, in delivery order. `user` is a GOG profile name or its `gog.com/u/` URL. `productId` is a string of digits. `total`, the wishlist's `totalProducts`, is set only when fewer games came because its later pages failed or were more than the server reads (§6); the web app then tops the Pile up with what came, so nothing is removed, and shows "GOG returned only N of M games" on the Pile header. An unknown or private profile answers 404, and so does one with no games, which GOG can't tell from a private one: the message shows in the Add Source dialog or on the Pile header, and the Pile is left as it was. An answer that isn't the measured shape answers 502. Not cached: they're user data, and the profile's user ids are never kept or logged.
   - `GET /api/openlibrary/shelf?user=&shelf=` → `{ items: [{ workId, title?, authors?, year?, imageUrl?, loggedAt? }], total? }`, in the log's order (§6). `user` is a username or the URL of the person's page. `total` is set only when some of the shelf's books didn't come; the web app then tops the Pile up. An empty shelf answers 200 with no items, a private log and an unknown user 404, a passing failure or an answer that isn't the measured shape 502. A long shelf takes minutes, so fly.io's idle timeout is raised (`fly.toml`). Not cached, and the username is never kept or logged.
   - `POST /api/shares` `{ encryptedCopy, lifetimeHours, deleteTokenHash }` → 201 `{ id, expiresAt }` (§13.3). `encryptedCopy` is in base64url, `lifetimeHours` is 1, 12, 24, 72 or 168, and `deleteTokenHash` is a SHA-256 in hex. A copy over the limit answers 413, one there is no room for 507.
   - `GET /api/shares/:id` → `{ encryptedCopy, createdAt, expiresAt }`, or 404 when the link has ended, was deleted or never was. Never cached.
   - `DELETE /api/shares/:id`, with the delete token in the `x-sortpile-delete-token` header, as a URL may end up in a log → 204, also when the link is already gone, or 403 when the token isn't the link's.
3. **Metadata cache**: SQLite through Node's built-in `node:sqlite` (ADR 0002). Table `metadata(key TEXT PRIMARY KEY, preview JSON, fetched_at, status)`, keyed by normalized key (§5.2). Entries are fresh for 7 days *(default)*, and a Price, or a preview answered for a Store country without one, for 1 day *(default)*. A Steam preview from before a store fact was kept (§5.1) isn't fresh at all, here and in the web app, so an update that adds a fact brings it to every Steam game the next time the app opens. An Open Library book's preview is fresh for 90 days *(default)* (in the web app only one that names its authors: one without may be from before Open Library had a provider), as is what an edition's page said (`edition:openlibrary:<OL…M>`): they rarely change. A match by ISBN or Goodreads id is not, since Open Library gains books. A provider whose Prices depend on the country (Steam, ITAD, GOG) caches them per country, under `country:<code>|<key>`. ITAD's game ids are cached by title (`itad:title:<title>`), GOG's currencies of a country by country (`gog:currencies:<code>`), and the page ITAD's or GOG's preview comes from under the page's own key, as the generic provider would. Failures are cached for 1 day *(default)*, so a broken URL isn't fetched on every request. Requests for the same key are coalesced. The cache file is `data/cache.db`, git-ignored. It holds at most 200,000 rows and 600 MB *(defaults)*: past either, the rows fetched longest ago are deleted. Each of the server's connections to the file looks at both every 500 of its writes *(default)*, so a few more may be there in between.
4. **Rate limits**: one queue per provider, with a concurrency and minimum interval per provider *(defaults)*: Steam GetItems batches of 200 appids, IGDB 4 req/s, TMDB 20 req/s, Wikidata one query of up to 100 slugs at a time and at most one a second, Open Library one query of up to 50 ISBNs, Goodreads ids or works at a time and at most one a second, with at most 30 waiting; after a 429 or a 503 nothing is sent to it during the `Retry-After` (30 s without one), what was asked is answered `retryLater`, and for an hour after a 503 its queries are half as big, down to 12; `boxd.it` 2 at a time and 4 a second with at most 20 waiting, generic 4 concurrent fetches, IsThereAnyDeal one batch at a time, spaced to stay under its 1,000 requests per 5 minutes, and nothing sent to it during a 429's `Retry-After`, and GOG's Prices one batch of 100 product ids at a time.
5. **Generic fetch safety (SSRF)**:
   - only `http`/`https` on ports 80 and 443;
   - the hostname is resolved, and private, loopback and link-local addresses are refused, including after redirects (at most 3);
   - 5 s timeout *(default)*;
   - only the first 1 MB *(default)* of HTML is read;
   - a `User-Agent` naming sortpile, with no user data.
6. **Secrets** (`STEAM_API_KEY`, `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET`, `TMDB_TOKEN`, `ITAD_API_KEY`, `SORTPILE_SESSION_SECRET`, `SORTPILE_PASSWORD`) come only from the environment (`.env` locally, git-ignored, and fly secrets in production). They are never logged or returned, the Inspector's request URLs included (§16.2). An unexpected error is logged by its name and where it was thrown only, since its message may quote a URL or a profile. A feature whose key is missing answers with a clear error, and the rest still works. Without `ITAD_API_KEY`, Humble and Fanatical pages simply have no Price (§5.3).
7. **Access** (ADR 0007): a deployed server answers only people who signed in, through Steam or with the shared password. Signing in gives access and nothing more: there are no accounts, and user data stays in the browser (ADR 0002).
   - **On or off**: access control is on while `SORTPILE_SESSION_SECRET` is set. It then needs `SORTPILE_ORIGIN`, the address people open (`https://<name>.fly.dev`), which is never taken from a request's headers. In production mode (`NODE_ENV=production`) the server refuses to start without both, or with an origin that isn't `https`. Elsewhere, unset means everything is open. `SORTPILE_PASSWORD` set without the session secret stops the start, and so does a session secret under 32 characters.
   - **Ways in**: each can be turned off by itself. `SORTPILE_STEAM_SIGN_IN` is `on` or `off`, and unset means `off`, so Steam is open only when the owner says so; any other value stops the start. The password is a way in while `SORTPILE_PASSWORD` is set. With access control on and neither way in, the server refuses to start.
   - **Steam**: `GET /auth/steam` redirects to Steam's OpenID 2.0 page, and `GET /auth/steam/return` verifies the answer with Steam itself before it trusts the steamID64. Any Steam account may sign in, except those in `SORTPILE_BLOCKED_STEAM_IDS` (separated by commas; one that isn't a steamID64 stops the start), which are refused on every request. While Steam sign-in is off, both paths answer 404, and the sessions it opened are refused, so turning it off leaves only the people with the password.
   - **Password**: `POST /auth/password`, from the landing page's form. Like signing out, it is refused from another site's page. One password is shared by everyone who has it.
   - **Session**: one signed cookie, `HttpOnly`, `Secure` and `SameSite=Lax`, good for 30 days *(default)* and renewed while in use. The server stores no sessions. `POST /auth/sign-out` clears it, and deletes nothing in the browser. Changing the password ends the sessions it opened, and changing the session secret ends all of them.
   - **What is open**: `GET /api/health`, the landing page (§7.10), `/auth/*`, a Share link's page (`/share/*`, §13.4), reading and deleting a Share link (`GET` and `DELETE /api/shares/:id`, §13.3), and the built files, which hold no secret. Every other `/api/*` path answers 401 with `{ error }`. `/` is the app for a signed-in person and the landing page for anyone else, whom any other path sends to `/`. While access control is off, `/auth/*` answers 404.
   - The steamID64 is never logged or stored by the server.
8. **Request limits**: each person may make 120 API requests a minute *(default)*, counted in memory by steamID64, or by client address for a password session or while access control is off in production. An IPv6 client counts by its /64 network, all of which one client holds. One more answers 429 with `Retry-After`, which the web app waits out. Attempts to sign in are limited to 10 a minute *(default)* per client address. Each person may make 20 Share links an hour *(default)*, counting only those that were made, and reading and deleting them, which need no session, are limited to 120 requests a minute *(default)* per client address (§13.3). Outside production nothing is limited.
9. **Versions and releases**: a version is `MAJOR.MINOR.PATCH` (SemVer), set in one place, `version` in `core`. About shows it, and `GET /api/health` → `{ ok, version }` answers with it.
   - `CHANGELOG.md` has one entry per version, newest first, written for someone who uses the app and has never seen its code. An agent drafts it (`/release`), and the owner approves it by merging its pull request, which also sets the version.
   - `npm run release` then releases what `main` sets: it builds the web app, runs the checks, tags the commit that set the version as `v<version>`, deploys that commit to fly.io, waits until the app answers with the version, and publishes the GitHub release with the entry as its text. The GitHub release is last, so that it never announces a version that isn't live. What is already done is skipped, so a release that stopped continues when it is run again.
   - The app links to the list of releases on GitHub, from the main menu after an update and from About (§7.1), and not to one version's page, which is published only after the deploy. It asks GitHub for nothing itself.
   - What is merged after the release's pull request waits for the next version.

## §13 Share links

A Share link opens a read-only copy of one Board, as it was when the link was made, for anyone who has the link, without signing in. The server keeps the copy encrypted and can't read it (ADR 0011).

### §13.1 What a link holds

1. The Board's name and compact setting, its Columns with their Lists (title, List colour), and each List's Cards in the order they show, sorted or not. A text search is ignored.
2. **Cards the Board's filter hides are left out**, unless the user asks for them. If they are included, the view opens with no filter on. Ranks on list are counted again over the Cards that go along, so that a gap doesn't tell of a hidden one.
3. Of each Card: its Target URL or text, title override, Card colour, and what its Item shows. That is the title, picture, site label, authors, release date, rating, Type and store facts as fetched, or the title and picture typed by hand (§5.4), and the completion time as fetched. The note goes along only if the user asks (off *(default)*), and Checked unless they say no (on *(default)*).
4. **Never:** Piles and Sources and what they delivered (Own rating, Liked, ranks, dates), User tags, Prices, a completion time typed by hand, and anything of another Board. A Card shows no Pile marks there.

### §13.2 Encryption and the link

1. JSON with a format version → `CompressionStream('deflate-raw')` → AES-GCM with a new random 128-bit key and a new random 12-byte IV for each link, through the browser's Web Crypto.
2. The link is `<origin>/share/<id>#<key>`, the key in base64url. The key is never sent to the server: not in a request, a log or an error. So a Share link pasted as an Item gets no preview, whose request would carry it.
3. The browser that makes the link also makes a random **delete token**, which isn't in the link, and sends the server only its SHA-256.

### §13.3 The server

1. `POST /api/shares`, for signed-in people only: the encrypted copy, the lifetime and the hash of the delete token → `{ id, expiresAt }`. The id is random, 10 characters *(default)*. The server takes only the lifetimes of §13.5.2.
2. `GET /api/shares/:id`, open to everyone → the encrypted copy with when it was made and when it ends, or 404 when it has ended, was deleted or never was. Never cached.
3. `DELETE /api/shares/:id` with the delete token, open to everyone, since the token is the proof. It answers the same when the copy is already gone.
4. The copies are in a SQLite file of their own, `data/shares.db`, apart from the metadata cache: id, encrypted copy, hash of the delete token, when it was made and when it ends. Nothing says who made it, and no request for a link is logged with its id.
5. A copy that has ended is never answered. It is deleted when the server starts, before a new one is stored, and every hour *(default)* while it runs.
6. **Limits:** 1 MB for an encrypted copy, 200 MB for all of them, and 20 new links an hour for each person *(defaults)*. When there is no room, a new link is refused with a message, and no link that still works is deleted for it. The two open endpoints count by client address, 120 requests a minute *(default)*, as in §12.8.

### §13.4 The view

1. `/share/<id>` is a page of its own, open to everyone like the landing page (§7.10). It fetches the copy, decrypts it in the browser and keeps it in memory only. It never opens the visitor's own data, and asks the server for nothing else: no previews, matches or session.
2. The Board shows as a Locked one does (§3.6), with no lock button to undo it. The page has the Board's name, the text search, the Filter button with its chips (§10.2), the compact toggle, collapsing a List, and any sort the app offers on a Board or a List (§10.4). It has no Piles panel, main menu, undo or Card editor. A Column's width can be changed, and the keys `/` and those that only move the focus (§7.5) work. What the viewer changes there isn't kept. The theme follows their system.
3. Under the Board it says "Shared copy from <date>, available until <date and time>", in the viewer's own time, and has a small "Made with sortpile" link to the landing page and TMDB's attribution (§1.3).
4. A link that ended, was deleted, has no key or can't be decrypted shows one message: "This link has expired or was deleted." When the server can't be reached, the page says that instead, with a way to try again.
5. The copy is untrusted: anyone who can sign in can make one. It is checked against the format before it is shown, may take at most 10 MB *(default)* once decompressed, and all of its text shows as plain text. Only `http` and `https` addresses become links or pictures, and a picture on our own host is left out, as asking for it would send our server the viewer's session.
6. The page asks search engines not to list it and sends no `Referer`. In a chat its preview is a general one, "A shared sortpile Board", since the server doesn't know the name.

### §13.5 Making and deleting links

1. **Share board…** in the main menu, beside Export, opens the share dialog for the open Board, a Locked one too. A Board with no Card to share can't be shared, and the dialog says why.
2. The dialog has the choices of §13.1 and how long the link works: 1 hour, 12 hours *(default)*, 1 day, 3 days or 1 week.
3. It says, before the link is made:
   - **what is included**: how many Lists and Cards, that it is what the user sees now, that titles and pictures they set are included, and, when the filter hides Cards, how many are left out, with a box to include them. While a text search is on, it says that the Cards it hides are included too (§13.1.1);
   - **what never is** (§13.1.4);
   - **what people can do**: anyone with the link can look, search and filter without signing in, and pass the link on; they can't change the Board, and won't see later changes;
   - **what our server sees**: an encrypted copy it can't read, its size, and when it was made and ends; that it doesn't keep who made it; the key is only in the link and in this browser, so only this browser can list or delete the link; the copy is removed when the link is deleted, or at the server's next clean-up after it ends (§13.3.5), but the host's daily snapshots of the server's disk can keep it, still encrypted, for about 5 days more.
4. After it is made, the link shows with a Copy button. Below are the open Board's other links that still work, each with when it was made, the time it has left, Copy and Delete. They show before a link is made too. When a link can't be made or deleted, the dialog says why, and a link that wasn't deleted stays.
5. The links are **device-only**: their keys and delete tokens are kept in `localStorage`, under `sortpile.shareLinks`, never in Settings, a Backup or the synced copy. So only the browser that made a link lists it. Those that have ended are dropped when the app opens.
6. **A link goes with its Board.** When this browser no longer has the Board, whether it was deleted here or went with a Restore or a Sync download, the app deletes its links. What is stored decides, since a tab doesn't hear of a Board made in another. If the server can't be reached, the app says that the links still work and offers to try again. It also tries when it next opens, and a link ends at its own time in any case. The confirmation of a Board's deletion says how many of its links will stop working. Undo brings the Board back, but not its links.
7. An edit to the Board doesn't reach its links. The user makes a new one.

## §14 Quality

1. **Performance budget**: a Board of 1,000 Cards in 10 Lists renders within 200 ms *(default)* of the data being loaded. A drag moves the ghost at 60 fps on that Board. Both are measured by a Playwright test (B8).
2. TypeScript strict everywhere. `packages/core` contains no browser-only or Node-only code.
3. Tests:
   - Vitest for `core` (operations, refresh algorithm, filters, normalization, codecs) and `server` (with recorded provider responses; tests never call real external services);
   - Playwright for user flows in `web`.
4. Accessibility basics: real buttons and inputs, visible focus, labels on icon buttons, and colour contrast that meets WCAG AA in both themes.

## §15 Not built yet

This file describes the app as it is, along with some parts that are designed but not built, which say so. What may come later is in the [backlog](BACKLOG.md): each area's file holds its open steps and its ideas.

## §16 Debug mode and the Inspector

A developer tool for the owner: paste a link and see everything the server got for it, to tell a store's problem from the app's, and to find fields worth filtering on (§10.1). It is not part of the product, so GLOSSARY has no entry for it.

### §16.1 Debug mode

1. The server is in debug mode while `SORTPILE_DEBUG_TOKEN` is set in its environment; otherwise `POST /api/inspect` doesn't exist (§12.2). The token is a secret like those of §12.6.
2. `npm run dev:debug` generates a random token and starts both halves with it, so nothing is typed. Plain `npm run dev`, and the e2e and B8 tests that use it, are unchanged.
3. On a deployed server, the owner sets the token as a fly secret while debugging and removes it afterwards. Opening the app with `?debug` turns the web app's debug mode on; the Inspector asks for the token once and keeps it in `sessionStorage`, never in Settings or a Backup.
4. Everything of the Inspector in the web app is a separate chunk, loaded only in debug mode: a normal load fetches none of it, so §14.1's budget is untouched.
5. The Inspector only reports bot walls and refusals. It never tries to get past them (ADR 0004).

### §16.2 An inspection

1. **Item links** run the real preview code (§5.3) with a recorder on: the same providers, rate-limit queues (§12.4) and fetch safety (§12.5). The cache is bypassed and never written, but its entry for the key is shown with its age. The catalog match (§5.5) runs too, afresh. The Store country is the current one unless the panel's picker sets another.
2. **Source links** run the server's Source code (§6) for every kind the link supports: a Steam profile its resolve, then wishlist and library; a GOG profile its library and wishlist, every page; a Letterboxd profile its diary feed. An Open Library person's page is read as their Want to Read shelf, and a shelf's page as that shelf. A Letterboxd list or watchlist link is reported as read from the export and nothing is fetched (ADR 0004). What a Source inspection reads, user ids included, is shown and never kept or logged.
3. Item and Source inspections answer one shape:
   - **summary**: the provider or Source kind, the final status, the challenge verdict, the time taken, and the cached entry's age;
   - **result**: the Preview with its `providerTags`, or the error a Card would show; for a Source, the Items delivered, GOG's `total` when set, the error a Pile would show, and the first 50 *(default)* parsed rows;
   - **metadata**: for a page, every `<meta>` tag, the `<title>`, the canonical link and each JSON-LD block, never the body (a refusal's HTML too, of which an inspection reads the first 64 KB *(default)*, for its title); for an API or a Source page, its raw JSON (the catalog match's too). Each block is cut at 256 KB *(default)*, with a mark that says so;
   - **routing**: the normalized URL, its key (§5.2), the provider, and the implied Type and Catalog (§5.5);
   - **requests**: each request's method, URL, status, final URL after redirects, content type, size, time, and response headers except `set-cookie`.
4. Keys and tokens in request URLs and headers are redacted on the server before the answer leaves it.
5. The **challenge verdict** comes from named rules: a status of 401, 403, 429, 503 or 511; Cloudflare's `cf-mitigated: challenge` header or its "Just a moment..." page title; and DataDome's and Akamai's marks on a 4xx, since both may mark ordinary pages too.

### §16.3 The Inspector panel

1. On the right of the Lists, taking its width from them as the Piles panel does (§7.1), and collapsed on every load. A top-bar button, present only in debug mode, opens and closes it.
2. Resizable like the Piles panel, by a separator on its left edge: width 400 px *(default)*, between 280 px *(minimum)* and 800 px *(maximum)*, kept in its own `localStorage` key, never in Settings, and never undone.
3. A link box, the Store country picker and, for a profile, the Source kind. One inspection at a time, and nothing of it is saved or undoable.
4. Top to bottom: the summary on one line, **Result** and **Metadata** open, then **Routing** and **Requests** collapsed. Each raw block can be collapsed. A Source's parsed rows each have an "Inspect" button that inspects that row's Item link. "Copy as JSON" copies the whole inspection.
5. In debug mode, the Item editor of an Item with a Metadata URL has an "Inspect" button, and an open Pile's menu has "Inspect Source" for a Source the server fetches; both open the Inspector filled in and run it.

## §17 Sync

Sync keeps the same Boards and Piles in every browser where the user turns it on, through one file in their own Dropbox (ADR 0008). It is off until then, and nothing is sent to Dropbox while it is off. The browser talks to Dropbox directly: our server never sees the data or the token.

### §17.1 Turning it on and off

1. "Sync with Dropbox…" in the main menu opens Dropbox, where the user lets sortpile use its own folder, and comes back. It is done once in each browser.
2. The **synced copy** is one file in that folder, `sortpile.json`, with the content of a Backup (§11.4), so it can also be restored by hand. It also holds a random id, made with each new synced copy and kept by every upload that replaces it, so that a copy made again after a deletion can be told from the one before (§17.5.4).
3. With no synced copy yet, this browser's data becomes it. With one, a browser that has no Items, no Sources, no Own piles of the user's making and at most one Board takes it without asking. Any other browser asks which to keep, as in a conflict (§17.5).
4. "Stop syncing" forgets the token, in every tab of this browser, and asks Dropbox to revoke it. If Dropbox can't be asked, the app says so and where to do it. This browser's data and the synced copy both stay.

### §17.2 When it syncs

1. A **check** asks Dropbox for the synced copy's revision: when the app opens, when the user returns to its tab (at most once every 30 s *(default)*), and before an upload. What it does depends on what has changed since this browser last synced:

   | This browser | Synced copy | Result |
   |---|---|---|
   | unchanged | unchanged | nothing |
   | changed | unchanged | upload |
   | unchanged | changed | download |
   | changed | changed | conflict (§17.5) |
   | either | deleted | upload, as a new synced copy |
   | either | made again since (§17.5.4) | conflict (§17.5) |

2. A change is uploaded 5 s *(default)* after the last one, and at most 60 s *(default)* after the first one not yet uploaded. Leaving the tab uploads at once if the browser allows it. A change that didn't get out is uploaded when the app next opens.
3. An upload names the revision it replaces, and Dropbox refuses it if the synced copy has changed meanwhile. A download likewise replaces nothing if a change was made here meanwhile. The check then runs again.
4. When the app opens, the stored data shows at once. Automatic refreshes (§4.4) wait until the check has ended, for at most 5 s *(default)*.
5. A download replaces all data, as a Restore does, so it clears the undo history. It waits while a drag, a dialog or a text field is active. Other tabs of the same browser then load the data again, and a change made in one before it has is refused with a message, since it belongs to the data replaced.
6. A synced copy with a newer `schemaVersion` is neither read nor overwritten: Sync pauses and asks the user to reload the app.
7. A request to Dropbox is given up after 15 s *(default)*, and an upload or a download of the synced copy after 60 s *(default)*, because the other tabs can't sync meanwhile.

### §17.3 What counts as a change

1. Every operation, undo and redo, a Restore, and a change to a setting that isn't device-only (§17.4).
2. Fetched data doesn't count by itself: previews, catalog entries, completion times, a Source's error and automatic refreshes. Every browser fetches these for itself, so counting them would make conflicts out of nothing. They go along with the next upload. A refresh the user asks for counts.

### §17.4 What stays on each device

The theme, the Piles panel's state and width, the open Pile and the active Board are device-only for Sync: a download keeps this browser's own. They are still in the file, as in any Backup. Column widths and collapsed Lists are never in it (§7.1, §7.6).

### §17.5 Conflicts

1. When both have changed, a dialog asks which to keep: this browser's data or the synced copy. Nothing is merged. The one not kept is first saved to the user's downloads as a Backup.
2. "Decide later" pauses Sync in this browser, and the main menu offers the choice again. The app also asks again when it is next opened. The dialog opens by itself only once no drag, other dialog or text field is active.
3. Two copies with the same data are not a conflict. Previews, catalog entries, fetched completion times, a Source's error and the times of its refreshes, and the device-only settings (§17.4) are left out of the comparison. What an automatic refresh changed in a Pile is not.
4. After the synced copy is deleted, the first browser to check makes a new one from its own data, however old. Every other browser finds an id that isn't that of the copy it last synced with, or none, and treats it as a conflict even with no change of its own, so nothing it had synced is replaced unasked. An answer that keeps this browser's data keeps the new copy's id.

### §17.6 Status

The main menu shows when this browser last synced, that changes are waiting, that a choice is needed, or why the last sync failed. The time is stored, so it shows after a reload without a connection too. A failed network is tried again at the next check, with no message elsewhere. If Dropbox refuses the token, Sync stops and the app says so once, with a way to link again, which the main menu keeps offering. Everything else keeps working.

## §18 The entry point for pages

Another program in the same browser can hand sortpile a page to add, through messages on the app's own page (ADR 0010). The app doesn't know who sends them and has no setting for it.

1. It answers only while the app is open and its data loaded, never on the landing page. It takes messages only from its own window and origin. Each message carries the entry point's version, and one the app doesn't know is refused with an answer that says so.
2. **It can be asked for** the Boards in their order, each with its name, whether it is locked, and its Lists' ids and titles in reading order (§3.2); the User tags in use; and the Cards that already hold a given URL. It gives nothing else.
3. **Adding a page** gives an id made by the sender, the URL, the preview read from the page, the page's JSON-LD type, a Pile, a destination, and what the user typed.
   - The Pile is My pile for now, whatever the message names.
   - The destination is a List, a new List on a Board by its title, or none, which leaves the Item in its Pile with no Card. A Card goes to the end of its List, and a new List gets a Column of its own, as one added in the app does.
   - It is one operation, new List included, undone with the app's own undo (§9).
   - When an Own pile already has the page, its Item is updated and gets the Card, and no new one is made (6).
   - Its id is the new Item's, so a page handed over twice is added once.
4. **What the user typed**: a title or image they changed is the Item's `manualPreview`, a Price they changed its Manual price, tags its User tags, a Type its Type, and a note the Card's note. What they left as it was is not stored as theirs. With no Type given, the rules of §5.5.1 apply.
5. **What the page gave** is kept in the fields every Item has. Its Price is never a Manual price.
   - For a URL whose key names a known service (§5.2, so a Letterboxd film's and a Goodreads book's too), or an IMDb title page, it is the Item's `preview` only until the usual lookup answers, which is asked at once, as for a link added by hand. The answer replaces all of it: a catalog entry alone doesn't, only the preview fetched for it. Until then, and when the lookup has no answer, it shows in place of the warning of §7.3.
   - For any other URL, the page's title and image are the Item's `manualPreview`, under what the user changed in them, so no fetch replaces them: the server may be given a sign-in page instead. All it gave is also the Item's `preview`, as if fetched when the page was read, and is fetched again by the usual ages (§12.3, §5.7.6), which may replace the description and the other details. Humble and Fanatical game pages are asked for at once, as their Prices depend on the Store country (§5.7.3).
   - When a fetch of such a page succeeds but gives no Price, the Item keeps the old one with its own date, so it is muted once it is due (§5.7.6). Nothing marks an Item as added from a page, so this holds for every Item with a manual preview that no Source delivered and whose Metadata URL is its Target URL and isn't a known service's.
   - The title and image stay when the Target URL is edited to another page, as typed ones do.
   - A page that gave neither a title nor an image leaves no `preview`, so it is fetched as a link added by hand.
6. **A page sortpile has already.** The answer says whether the page's Item in an Own pile was added, updated, or had nothing to change.
   - **In an Own pile**, My pile or another, the Item with the same normalized Target URL (§5.2) is updated, and stays in that Pile. Of several, it is one with a Card on the destination's Board, or else the newest. An Item that only a Source delivered is never changed (§5.6).
   - The page's Price and other details replace older ones, and what the page doesn't give stays. For a page a lookup knows (5), what the lookup gave stays and the page fills in only what is missing. A Price fetched for the Store country stays too. An Item that shows a catalog entry's or a custom Metadata URL's preview keeps it.
   - The title and image of its manual preview stay unless the user changed them for this save, since nothing tells typed ones from a page's. One without any takes the page's, as a new Item does. The Type stays too, and User tags are added to the Item's own.
   - **On the destination's Board**, when the Item or a Duplicate is Placed there (§3.4), no Card is added and the one there keeps its note. The answer names the List that holds it, also when the Board is locked. The sender can then ask to move that Card to the destination, which is one operation. When no Own pile has the page, as when only a Source's Item is Placed there, nothing changes at all, and the answer says so.
   - One undo takes back the Card and what the user typed. A fetched preview is kept through an undo (§9), and one read from a page counts as fetched.
7. **A destination that can't take it.** When the List or Board is gone, or the Board is locked, the Item goes to My pile without a Card, and so without its note, and the answer says so.
8. A page that arrives with nobody there to read the answer (a waiting page, §19.4) is marked so, and the app then says itself what 6 or 7 did, in one message for all that arrived together. It says nothing of those that went where they were meant to. For a page that was already on the Board, the note typed is dropped, and everything typed when no Own pile has the page.
9. The answer comes only once the change is stored. Pages are taken after Sync's first check, or 5 s *(default)* without its end (§17.2.4), so that a download can't replace them and they don't cause a conflict. When another tab has changed the data, it is loaded again first, which clears this tab's undo history. While a download waits for the user to finish something (§17.2.5), pages wait too. A change refused because a synced copy came in between (§17.2.5) is answered as not added, and the sender keeps the page. So is any page while an earlier change isn't stored, until sortpile is loaded again.

### §18.10 The messages

They are sent with `window.postMessage` to the page's own origin. Their types are in `packages/core/src/api/pages.ts`, with the check of all that comes in and its limits. The version is 1.

- **A request** is `{ sortpile: "request", version, id, question }`. The sender makes the `id`, which the answer repeats.
- **An answer** is `{ sortpile: "answer", version, id, ok: true, answer }`, or with `ok: false` and a `reason`: `version` for one the app doesn't know, `invalid` for a question it can't read. What isn't a request at all gets no answer.
- **Ready**, `{ sortpile: "ready", version }`, is sent once, unasked, when the app begins to take pages (9).

| `question` | `answer` |
|---|---|
| `{ kind: "hello" }` | `{ ready }`: whether it takes pages yet |
| `{ kind: "boards" }` | `{ boards: [{ id, name, locked, lists: [{ id, title }] }], userTags }` |
| `{ kind: "placed", targetUrl }` | `{ cards: [{ cardId, boardId, listId, listTitle }] }`, at most one per Board |
| `{ kind: "addPages", pages, waited? }` | `{ pages }`: for each page `{ stored: true, outcome, listTitle? }` or `{ stored: false, reason }` |
| `{ kind: "moveCard", cardId, destination }` | `{ moved: true }` or `{ moved: false, reason }`, with `gone`, `locked` or `not-stored` |

- A page is `{ id, targetUrl, pile, preview?, pageType?, destination?, type?, manualPreview?, manualPrice?, userTags?, note? }`. A destination is `{ listId }` or `{ boardId, newListTitle }`.
- `outcome` is one of `list`, `new-list`, `my-pile` (with `refused` when the destination can't take it), `already-placed` and `repeated`. Its `item` says what happened in the Own piles, and is missing when none of them has the page.
- Each page is an operation of its own. One that isn't valid is answered `invalid` and doesn't hold back the others. `not-stored` says nothing against the page: the sender keeps it and hands it over again later.
- Requests that change something are carried out one at a time, in the order they came. Those that arrive before the app is ready wait and are answered then; questions are answered at once.
- A date later than now counts as now.

## §19 Browser extension

The browser extension saves the page the user is on as an Item, with a Card on a List or in My pile alone. It should be as unobtrusive as it can: one click, and no more questions than it needs. It is for Firefox first, then Chromium browsers (Chrome and Opera; Edge should work but isn't tested). Phones aren't supported.

### §19.1 What a click does

1. The icon and the keyboard shortcut, Alt+Q *(default)*, do the same. The user can change the shortcut in the browser. What happens depends on "Show the Card before saving", on *(default)*, and on whether the defaults (§19.3) say where the page goes:

   | Show the Card | The defaults say where | Something is missing |
   |---|---|---|
   | On | the save panel, destination filled in, with **Save** | the same, and the user picks the destination |
   | Off | saves at once; only the icon changes | a small menu with only what is missing |

2. Every page goes to a Pile, My pile for now (§19.3.4). The destination is where its Card goes too: a Board and one of its Lists, "New List…" on that Board, or "No Board, just the Pile". Locked Boards are shown but can't be picked. New Boards are made in the app only.
3. "Save with options…", in the icon's right-click menu, opens the save panel whatever the setting says, so that a new List and edits are always within reach.
4. A page that can't be read (the browser forbids some) is saved with its address and the tab's title. One whose address isn't `http(s)` can't be saved, and the icon and the panel say so.

### §19.2 What is read

1. The page is read by ADR 0009's limits, in the order the generic provider uses (§5.3), by the same code in `core`: title, site, image, description, Price, rating, release date and JSON-LD type.
2. The URL is the one in the address bar, without tracking parameters (§5.2). The page's own canonical address is not used, as some pages name another page.
   When a site has changed the address without loading a new page and still describes the first one, by its canonical address, only the title is read. A page still arriving is read after 1.5 s *(default)*, and one that can't be read within 2.5 s *(default)* counts as one that can't be read at all.
3. The image is the one the page declares. The user can step to its other large images, at least 200 px *(default)* on both sides and at most 20 *(default)*, or to none. Only the image's address is kept.
4. Text selected on the page becomes the note.

### §19.3 Defaults and settings

All settings are the extension's own, kept in each browser: they are in neither Sync nor a Backup.

1. The settings have the Pile and the Board as separate choices, so that a Pile never looks like a Board's alternative. The Pile has only My pile for now (4). The Board is "Ask each time" *(default)*, "No Board, just the Pile", or one Board, the default. Each Board can have a default List, whether or not it is the default Board.
2. Only what is missing is asked for: with a default Board that has no default List, the List; with none, the Board, and then its List if that Board has no default. A default that was deleted, or whose Board is locked, counts as missing. When sortpile has lost it since the names were copied (§19.4.3), the page goes to My pile, and sortpile says so (§18.8).
3. "Show the Card before saving" (§19.1.1), and which of the optional fields the save panel shows (§19.5.2), none *(default)*.
4. Once the user can make Own piles ([backlog](areas/boards-and-piles.md)), a page goes to the default Pile of its Board, or with no Board or no default there to the main default, as a link added in the app does. The extension has no default Pile of its own. The save panel names the Pile, to change for one save (§19.5.2). The extension never stops to ask for it, and a deleted one becomes the default.

### §19.4 Delivery and waiting pages

1. With sortpile open in a tab, the page is handed over at once (§18). With several open, only the one used last gets it. One that takes longer than 0.5 s *(default)* to answer is passed over for another that has: the landing page and a Share link's page never answer.
2. With none open, or none that answers within 3 s *(default)*, it becomes a **waiting page** and is handed over when sortpile next opens. It leaves the extension only once sortpile has answered that it is stored. All that wait are handed over together, oldest first, whenever an open sortpile is ready, with 20 s *(default)* to answer: as it opens, and when the user turns to its tab or saves another page. A page that sortpile refuses as invalid isn't handed over again: a waiting one stays in the extension, listed apart, until the user removes it, and one just saved gets the red mark.
3. The extension keeps a copy of the names of the Boards and Lists and of the User tags, taken as sortpile opens and each time the user turns from it to something else, so that the menus work without it. Before the first copy, the only destination is My pile, and the panel says to open sortpile once.
4. The user must always be able to tell which of these happened, by shape as well as colour. The icon is the logo in blue, as the app's tomato is too close to the red mark, and takes the colour of what happened:
   - a green check for 1.5 s *(default)*: the page is in sortpile;
   - an amber icon and the number of waiting pages, which stay until none waits: it is **not** in sortpile yet;
   - a grey "already there" mark for 1.5 s *(default)*: no Card or Item was added, though the Item may have been updated (§18.6);
   - a red mark: it couldn't be saved.
5. While pages wait, the panel says so first: "3 pages are waiting. Open sortpile to save them.", with a button that opens it, and lists them, each with a way to remove it. The settings page shows the same. Where the browser no longer lets the extension reach sortpile, which Firefox lets the user choose, both say so and offer to allow it. With "Show the Card" off, a click still saves, and the icon's right-click menu has "Open sortpile to save 3 pages".
6. There is no undo in the extension: sortpile's own takes a saved page back.
7. The save panel, at the bottom, and the settings, at the top, say whether the extension is connected, which is whether a page would be handed over now (1): a green dot and "Connected to sortpile", or a grey dot and "Not connected to sortpile. The extension will keep this page until it is." (in the settings, "your pages") The grey isn't red, as nothing is wrong. Both follow sortpile being opened and closed.

### §19.5 The save panel

1. It is as small as it can be: the image, the title, the site and Price, the destination, **Save** and the connection (§19.4.7). For a known service it says that sortpile will fill in the details, since its lookup decides them (§18.5).
2. The user can always change the title, the image and the destination. The destination is one small line, "My pile · Wishlist › To buy" or "My pile · No Board", with **Change**, which puts selects for the Pile, the Board and the List in its place, for this save only. Without it, only what the defaults leave open is asked for (§19.3.2). The note, the User tags (suggested from those in use), the Type and the Price are optional fields: each shows only once the user has ticked it in the settings. All are filled in where the page gives them, and none is required. What a hidden field would hold is still saved, such as the selected text as the note (§19.2.4). The Type is filled in from the URL or the page's type (§5.5.1), and is empty when neither says. The note is hidden when the page goes to no Board, as only a new Card takes one. An image or a Price the user takes away is left out of what the page gave, so a later fetch of the page may bring one.
3. Card colour and Checked are left to the app.
4. When the page is already on the Board, it says "Already in Wishlist", and the button is **Update**. With another List picked, there are two: **Move it here**, and **Update only**, which leaves the Card where it is. The note is hidden, as that Card keeps its own. It knows this only while sortpile is open. When My pile doesn't have the page, nothing the user typed is kept (§18.6), and sortpile says so. A move that can't be made, as when that List is gone, leaves the Card where it is with the "already there" mark, and one asked for while sortpile stops answering is dropped: the page then waits (§19.4.2) without it.
5. Enter in the title or on **Save** saves, and Esc closes without saving. After a save it closes, and the icon says what happened.
6. From the icon's right-click menu (§19.1.3) it opens in a small window where the browser doesn't let it open under the icon.

### §19.6 Permissions and installing

1. It asks for the page clicked on (`activeTab`), for sortpile's own address, for its own storage, and for its line in the icon's right-click menu. Never for all sites, cookies or history.
2. It works with `https://sortpile.fly.dev` only. A development build works with localhost instead.
3. It declares that it collects no data, and sends nothing to any server. It doesn't run in private windows.
4. At first it is installed by hand: in Firefox from a file Mozilla has signed without listing it, in Chrome and Opera from a folder. Store listings come later. It has its own version, apart from the app's.
