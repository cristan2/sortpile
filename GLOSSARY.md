# sortpile

sortpile gathers Items from external Sources into Piles, from which the user distributes them as Cards onto the Lists of their Boards.

## Gathering

**Source**:
A configured origin of Items, such as "Steam wishlist of profile X" or "uploaded file games.csv". It has a Type and default metadata settings.
_Avoid_: Provider (that word is for metadata providers), feed, import, connection

**Pile**:
A starting group of Items that every Board can take Items from: the Items one Source has delivered, or an Own pile. There is exactly one Pile per Source. The user never edits a Source's Pile; only a refresh of its Source changes it, or the user deleting one of its Items everywhere.
_Avoid_: Shelf, backlog, base list, library, deck

**Own pile**:
A Pile that no Source fills, so the user does, by hand. My pile is one, and the user can make and name others. An Item is in at most one Own pile. One the user made can have a Type and use shared metadata, for what is added to it by hand.
_Avoid_: Custom pile, manual pile

**My pile**:
The built-in Own pile, which can't be renamed or deleted. It holds Items the user added by hand and Orphans the user kept. It is never refreshed, and its Items can be edited.
_Avoid_: Added by hand, manual list

**Default Pile**:
The Own pile that takes what the user adds on a Board. The **main default** is My pile until the user picks another; a Board can have its own, which overrides it. A Source's Pile is never one.

**Orphan**:
An Item that has lost its last Source but still has at least one Card. It moves to My pile and remembers its original Source.
_Avoid_: Stale item, removed item

**Top-up**:
A refresh that only adds Items to a Source's Pile and never removes one, used when the service shows only its latest entries, as the Letterboxd diary's RSS feed does. It also brings the Own rating and Liked of the Items it already holds up to date.
_Avoid_: Sync, partial refresh

**Letterboxd export**:
The ZIP of CSV files that Letterboxd gives a member from its settings. Letterboxd watchlist, list and diary Sources read their Items from one, and uploading a newer one refreshes them all. Always say "Letterboxd export": a bare Export is a copy of a Board.
_Avoid_: Archive, backup, Letterboxd data

**Goodreads export**:
The CSV file of a member's whole library that Goodreads gives them. Each of its shelves can become a Source, and uploading a newer one refreshes those the user chooses. A **shelf** is always Goodreads' or Open Library's own grouping of books, never a Pile.
_Avoid_: Goodreads data, library, feed

**Reading log**:
The three shelves an Open Library user puts books on: Want to Read, Currently Reading and Already Read. Each can become a Source, which the server fetches while the log is public.
_Avoid_: Bookshelf, book list, Open Library lists (those are another thing there)

**Pile order**:
The initial order of a Pile: the Source's own ranking if it has one (e.g. Steam wishlist order), otherwise the order in which the Source delivered the Items.
_Avoid_: Priority

**Own rating**:
The user's own rating of an Item at a Source, such as their Letterboxd or Goodreads stars or their IMDb points. It belongs to the Source that delivered it, like the Source's rank, and is on the same 0 to 100 scale as a preview's rating, so ½ star or 1 IMDb point is 10, and 5 stars or 10 points are 100. An unrated Item has none, never 0.
_Avoid_: Rating (that is the provider's, in the preview), score, user rating

**Liked**:
Said of an Item the user liked at a Source, such as a film they hearted on Letterboxd. It belongs to the Source that delivered it.
_Avoid_: Favourite, loved, starred

## Items

**Item**:
One thing that can be put on a List: a URL or plain text, with its preview. One record, shared by every Board it appears on.
_Avoid_: Element, entry, game (an Item need not be a game)

**Plain-text Item**:
An Item with no URL, just text. A valid Item in its own right, with no catalog entry.
_Avoid_: Note, to-do

**Type**:
The kind of thing an Item is: game, film, book, product or other. A Source or an Own pile may also have the type **mixed**, which means each Item gets its own Type.
_Avoid_: Category, media type

**Target URL**:
The page that opens when the user clicks the Item.
_Avoid_: Link, store URL

**Metadata URL**:
The page an Item's preview comes from. The same as the Target URL unless the user overrides it, either with the catalog entry's URL or with any other URL.
_Avoid_: Preview source, info link

**Preview**:
What an Item shows instead of its bare URL: title, site name, image, rating, as read from its Metadata URL.
_Avoid_: Card face, thumbnail

**Price**:
What an Item costs at its store, as last fetched from its Metadata URL: a final amount in one currency, with the original amount when the store shows a discount. A free game has a Price of zero.
_Avoid_: Cost, deal

**Manual price**:
A Price the user typed for an Item. It wins over the fetched Price, which is kept beside it.
_Avoid_: Custom price, override price

**Completion time**:
How long a game takes to complete, as IGDB's users submitted it: one hastily, one normally and one completely. An Item shows the normal one. Any may be missing.
_Avoid_: Time to beat, playtime (that is how long the user has played), length, duration

**Manual completion time**:
A completion time the user typed for an Item. It wins over the fetched ones, which are kept beside it.
_Avoid_: Custom time, override time

**Runtime**:
How long a film is, as TMDB gives it. It is apart from a game's Completion time, and can't be typed by hand.
_Avoid_: Duration, length, completion time

**Store country**:
The country whose Prices the user wants from stores that let sortpile ask for one, such as Steam, or Humble and Fanatical through IsThereAnyDeal. It decides the currency only where the store allows it; other stores price a page for wherever the server is.
_Avoid_: Region, locale, currency setting

**Preferred currency**:
A currency the user keeps first in the Manual price's currency picker, which then hides the others behind "Show more currencies…". Saving a Manual price makes its currency preferred.
_Avoid_: Favourite currency, default currency

**Store facts**:
What a store says about the game it sells, kept in its preview for filtering: its platforms, Steam Deck compatibility, whether it supports VR, is VR-only, has a demo, is in Early Access or is coming soon, and its kind of product. Only Steam gives them. A missing one is unknown, not false.
_Avoid_: Store info, store metadata

**Kind of product**:
What a store sells under a page: a game, DLC, software, a soundtrack or other. A store fact, not the Item's Type: a soundtrack's Item may still have the Type game.
_Avoid_: Type, product type, app type

**Metadata provider**:
The part of the server that fetches previews for one kind of normalized URL: Steam, GOG, TMDB, IGDB, Open Library, or the generic provider, which reads any page's own description of itself (its structured data, Open Graph tags and title).
_Avoid_: Scraper, fetcher

**Catalog**:
A shared database of things of one Type, used for identity and metadata across platforms: IGDB for games, TMDB for films, Open Library for books. A book's catalog entry is the work, whatever the edition.
_Avoid_: Metadata source, database

**Catalog entry**:
The Catalog record an Item corresponds to, e.g. "the IGDB catalog entry for Hades". Items on different platforms with the same catalog entry are Duplicates.
_Avoid_: Work, master, canonical item

**Duplicate**:
Two or more Items with the same catalog entry, or the same Target URL, in different Piles or in the same one, or joined through another Duplicate. Duplicates are never merged: each Pile keeps its own Items, and Duplicates share only their placement on a Board.
_Avoid_: Copy

**Provider tag**:
A label a Source or Catalog attaches to an Item, such as a Steam store tag or a TMDB genre. Read-only.
_Avoid_: Genre (it is just one kind), category

**User tag**:
A label the user attaches to an Item. It is shared across all Boards. The user adds and removes their own in sortpile; those they gave the Item at a Source (a Letterboxd diary entry's Tags, their own Goodreads shelves) come with the Source, are changed only there, and are shown with the user's own.
_Avoid_: Label, category

## Boards

**Board**:
A named workspace made of Lists, arranged in Columns. A Board takes any Item once; only a List moved from another Board can bring a second Card of one.
_Avoid_: Project, workspace, page

**Locked**:
Of a Board: protected against any change to its name, Lists and Cards until it is unlocked. Its search, filter and other view choices still work.
_Avoid_: frozen, read-only, archived

**Column**:
A vertical slot on a Board that holds one or more Lists, top to bottom. A new List gets a Column of its own. In conversation, "stack" may mean a Column, or two or more Lists in one. As a verb or description it is fine ("stack a List under another", "stacked Lists"); as the name of the thing, use Column.
_Avoid_: Stack (as a term), lane

**List**:
A titled run of Cards in a Column of a Board, in an order the user arranges.
_Avoid_: Column, lane, group, stack

**List colour**:
The background colour the user gives a List, from the same choices as a Card colour, the presets a little darker. It fills the List behind its Cards, which keep their own; in Simple view, a Card with no Card colour shows the List's.
_Avoid_: Column colour, theme

**Pile colour**:
The background colour the user gives a Pile's header row in the Piles panel, from the same choices as a List colour. The Pile's Items stay plain. It belongs to the Pile, so it shows whichever Board is open.
_Avoid_: Source colour

**Board colour**:
The colour the user gives a Board, from the same choices as a List colour. It fills the top bar while that Board is open. Its Lists and Cards keep their own.
_Avoid_: Theme, background

**Pile mark**:
The small outlined logo on a Card that stands for one Pile holding the Card's Item or a Duplicate of it, in a stronger shade of the Pile's colour. A Card in three Piles has three.
_Avoid_: Duplicate marker, Pile icon

**List total**:
The sum of the Prices a List's Cards show, one amount per currency, with the number of Cards it covers. A Checked Card is counted but its Price is left out. It covers only the Cards the List shows while a search or filter hides some.
_Avoid_: Price calculation, sum, subtotal

**Card**:
An Item placed on a List of one Board. It can carry a title override, a note and a Card colour, and be Checked, all of which apply to that Board only.
_Avoid_: Note, item (when the placement is meant), ticket

**Card colour**:
The background colour the user gives a Card: one of a few muted presets, or any custom colour. Like the note, it belongs to the Card, so it applies to that Board only.
_Avoid_: Label, highlight, tag colour (User tags have no colour)

**Checked**:
Said of a Card the user ticked, such as a gift bought or a film watched. It turns grey with its text struck through, and its Price leaves the List total. It belongs to the Card, so the same Item can be Checked on one Board and not on another.
_Avoid_: Done, completed, archived

**Hidden Pile**:
A Pile the user chose not to show on one Board. The Piles panel, its search and the add boxes' suggestions leave it out while that Board is open; its Cards stay, and other Boards still show it. A Board shows every Pile until the user hides one.
_Avoid_: Disabled, removed, archived, closed (an open Pile that was collapsed), filtered

**Placed**:
Said of an Item that has a Card on the current Board, or whose Duplicate has one. Unplaced Items are what a Pile offers by default.
_Avoid_: Used, assigned

**Rank on list**:
A Card's position in its List as the user arranged it, by adding the Card or dragging it.
_Avoid_: Priority, Pile order (that is the Source's ranking)

**Initial order**:
The order a Pile, List or Board returns to when its sort is reset: Pile order for a Pile, Rank on list for a List, the user's arrangement of Columns and their Lists for a Board.
_Avoid_: Default sort, natural order

**Ghost**:
The copy of a Card, Pile Item or List header that follows the pointer during a drag.
_Avoid_: Drag image, preview (that word is for an Item's metadata)

**Drop indicator**:
The thin line that shows where a dragged Card or List would land if dropped now.
_Avoid_: Insertion line, drop line, anchor, placeholder

**Flick**:
On a touch screen, letting go of a picked-up Card or Pile Item while the finger still moves fast sideways. It sends the Card to the Column on that side, wherever the finger is.
_Avoid_: Swipe (that scrolls), throw

## Saving from the browser

**Browser extension**:
The companion that saves the page the user is on to sortpile, from the browser's toolbar.
_Avoid_: Add-on, plugin, clipper

**Waiting page**:
A page the user saved while sortpile wasn't open. It isn't an Item yet: it is only in the browser extension, until sortpile next opens.
_Avoid_: Queued item, draft, pending Card, unsynced (Sync is something else)

**Save panel**:
The small panel the browser extension opens under its icon, showing the Card about to be saved and where it goes.
_Avoid_: Popup, dialog, preview

**Default Board**, **default List**:
Where the browser extension saves when the user picks nothing else: at most one Board, and at most one List per Board. The user can also choose no Board, and then a page goes only to its Pile. They belong to the browser extension, and the app doesn't know them.
_Avoid_: Favourite, inbox

## Access

**Landing page**:
The page that says what sortpile does and offers the ways to sign in. Anyone who hasn't signed in sees it in place of the app.
_Avoid_: Home page, welcome screen, login page

**Sign-in**:
Proving to the server that one may use it, through Steam or with the shared password. It gives access only: it brings no Boards along and creates no account.
_Avoid_: Login, account, registration, user profile

## Sharing and data

**Backup**:
A full copy of all the user's data that the app can restore.
_Avoid_: Export (that is human-readable output)

**Sync**:
Keeping the same Boards and Piles in every browser where the user turned it on, by uploading and downloading the synced copy.
_Avoid_: Refresh (that is for Sources), cloud save, account

**Synced copy**:
The one file, with the content of a Backup, that Sync keeps in the user's own Dropbox. It is replaced whole, never merged.
_Avoid_: Remote, cloud backup, master copy

**Sync conflict**:
Changes both in this browser and in the synced copy since they last matched, a synced copy made again after it was deleted, or different data in the two when a browser first turns Sync on. The user picks which one to keep.
_Avoid_: Merge, clash

**Export**:
A human-readable copy of a Board, e.g. as text or markdown. It cannot be restored. Not to be confused with a Letterboxd export, the file a Source reads.
_Avoid_: Backup, dump

**Filter**:
What a Board, a Pile or the search of all Piles hides by facts about its Items, such as "has a demo". Each of its fields is Off, Include (show only the Items known to have it) or Exclude (hide the Items known to have it). It hides Items and never moves or removes them.
_Avoid_: Search (that is by text), query, view

**Section** *(not built)*:
A header row inside a List that groups the Cards below it until the next Section. Lists stay flat: a Section is not a List.
_Avoid_: Sublist, nested list, group

**Board link** *(not built)*:
A Card that opens another Board instead of a web page.
_Avoid_: Sub-board, nested board

**Share link**:
A link that opens a read-only copy of a Board, as it was when the link was made. Anyone who has the link can look at it, without signing in, but can't change it. It is not a live view, and it stops working after a time chosen when it is made, or when its maker deletes it or the Board.
_Avoid_: Invite, collaboration link

**Shared copy**:
The copy of a Board that a Share link opens. The browser that shares it encrypts it, and the server keeps it without being able to read it, until the link ends.
_Avoid_: Snapshot, synced copy (that is Sync's)

**Delete token**:
The secret that proves the right to delete a Share link. Only the browser that made the link has it.
_Avoid_: Password, key (that is what decrypts the shared copy)
