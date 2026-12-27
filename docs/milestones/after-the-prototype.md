# After the prototype

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `A`.

**Unrefined.** Ideas with no steps yet, in no particular order (SPEC §15). The owner decides what moves into a milestone.

- Sections inside Lists, and Board links (GLOSSARY).
- User tags.
- Books beyond milestone [K: Books](books.md), set aside on 2026-12-26:
  - A local books file made from Open Library's monthly dumps, asked before its API. Trimmed to ISBN, work, title, author, year and cover id it is estimated at 4 GB for every book, or under 1 GB for the 3.4 million works on someone's Open Library shelf. It takes 17.7 GB of downloads to make, on another machine than the server, and the fly.io volume would be extended to hold it (a machine mounts only one). Worth it if the API proves slow or unreliable, or for search over all books.
  - Searching for a book by title while adding by hand.
  - LibraryThing and BookWyrm Sources, from their export files. Check first whether M2's CSV Source is enough.
  - Hardcover, whose API needs the user's sign-in, against SPEC §6's rule on credentials.
- Named filter views.
- Board groups (word to be decided; not "category").
- User accounts (managed Postgres); short share links. Sync through the user's own Dropbox is milestone [Y: Sync](sync.md), which also holds the other ideas for Sync.
- Separate data for each person who uses the same browser (the owner's request, 2026-12-27). Each has their own Boards, Piles, Settings and Sync, and the app lets them switch. It needs no account and nothing on the server, so ADR 0002 and ADR 0007 stand; user accounts, above, are a different idea.
  - It keeps the data apart, not private: anyone at that browser can open anyone's. The owner accepts this.
  - Until then there is one person per browser, and no step handles several people sharing Boards or Piles. Someone who needs it now can use a browser profile for each person.
  - A start: one IndexedDB database per person, since `IndexedDbStorage.open` already takes a name. What is kept outside it must be split too: the Dropbox link and sign-in, the `BroadcastChannel` and lock of Sync, the collapsed Lists and the column widths. If Sync is missed, one person's data could replace another's.
  - To settle: the word for it (not "profile", which here is a person's page at a Source, nor "account"); how a tab knows whose data it shows, and what an already open tab does on a switch; that the existing data becomes the first person's, with nothing lost; whether a Backup and a Restore are for one person or all; and deleting a person's data.
- "Add this page to sortpile" (the owner's idea, 2026-12-22): a browser extension's button that adds the page the user is looking at, with its title, image and Price, to My pile or a List (user can set a default board or list to add to, or the extension can ask every time). It would read only the page it is clicked on, so it could also give previews of stores that refuse the server's fetch. It waits for [Sync](sync.md): until then what it adds is in one browser only and easily lost. It needs a new ADR beside ADR 0004. An extension that imports from a Source is in [M: More Sources](more-sources.md).
- Revisiting "once per Board".
- Full drag mode (a B9 finding): an app-wide setting, stored and never undone like the Piles panel's state. Off, a drag shows the ghost and the drop indicator, as now. On, the Cards or Lists under the ghost move aside to make room for the dragged one, as in Nullboard, and a List's ghost is the whole List, not just its header. Needs a new SPEC §8.8, which today forbids re-rendering the Lists during a drag, and must keep the B8 drag budget.
- CSV Export (§11.5; moved from milestone I on 2026-12-12).
- User-made Types. Today's five are fixed because a Type picks a Catalog (§5.5.2); the "Type?" chip (I5) maps a page's type onto them.
- Bundle Prices (Humble, Fanatical) from IsThereAnyDeal's `/bundles/v1`, matched by the store URL inside each bundle's link, and a rule for a bundle's tiers (measurements/I6.md §3.6). Humble and Fanatical's own JSON is behind a bot wall, so no per-store provider.
- Letterboxd diary refresh removes deleted entries (an F8 finding). Today the RSS top-up only adds (§4.3), because the feed holds just the latest 50 entries, so a film deleted from the diary stays in its Pile until a new export ZIP refreshes it. The owner expects Refresh to match the account. A start: remove a film that came only from the feed once it leaves the feed while newer than the feed's oldest entry. Check first whether deleting a diary entry on Letterboxd also unmarks the film as watched, since the diary Pile's rows come from `watched.csv`.
- Stacked Lists: planned on 2026-12-21 as milestone [C: Columns](columns.md).
- Price across Duplicates (from the G planning, 2026-12-14): a Card shows only its own Item's Price, so the Steam and GOG copies of a game can't be compared. A view of the cheapest copy, or the Duplicates' Prices in the Card's tooltip.
- A List drag in the B8 frame-rate test (from the C4/C5 review, 2026-12-21): the 60 fps test drags only a Card; List drags (C5) are covered only by a re-render count. Nice to have.
