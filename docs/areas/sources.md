# Sources, previews and Prices

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

Where Items come from and what is known about them. New steps' IDs start with `M`; K4 keeps the ID it was planned with. SPEC: §4, §5, §6, §7.11, §12. ADR 0002, ADR 0004, ADR 0006.

Every change to what a Source, a link or a file can do also updates the Source support list (SPEC §7.11).

## Decisions that bind new steps

- **The user's data and credentials stay on their device** (SPEC §6). sortpile never asks for a password, a sign-in code or a token of another service, not even to pass it on. A service that needs the user's sign-in is read from a file the user makes on their own machine, which the browser parses and never uploads. The server is still asked for previews and catalog entries by URL or id.
- **Epic is read from a file.** Ruled out: running Legendary or calling Epic's launcher API on our server, because it would hold a token that can do far more than read the library.
- **Goodreads and StoryGraph are read from the CSV file the user exports.** Goodreads has given out no API keys since 2020 and retired its RSS feeds in October 2026, and StoryGraph has no API.
- **A book with no match is still imported**, with the title and author from its row. Only ISBNs and Goodreads book ids go to the server. Reviews and private notes are not imported.
- **Many large stores block automated fetches**, and ADR 0004 rules out getting around that. Their pages give only a bare preview, or none. That is expected, not a bug: the Item editor's remedies and the Manual price are the answer.

## Open steps

M2, M4 and M6 all touch the "Add pile" dialog, so each one to finish after another merges it first. M3 needs the owner's list from [Legendary](https://github.com/legendary-gl/legendary), an open-source Epic client. The owner doesn't need M6 soon: take another step first.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| M2 | [CSV Source with a column mapping](../build-log/M2.md) | Shared | Agent | M1 | Ready |
| M3 | [Spike: the Epic library, from Legendary's list or Epic's own pages](../build-log/M3.md) | Shared | Agent, Human review | — | Ready |
| M4 | [Epic library Source](../build-log/M4.md) | Shared | Agent | M1, M3 | Blocked |
| K4 | [StoryGraph Source, from its CSV export](../build-log/K4.md) | Shared | Agent | K3, K6 | Ready |
| M6 | [IsThereAnyDeal Source, from a filtered link](../build-log/M6.md) | Shared | Agent, Human review | — | Ready |

## Ideas

Not planned, in no particular order.

**Sources**

- Trakt, which would be the first live film Source. Check that public profiles can be read without the user signing in.
- itch.io. Check what can be read within the rule on credentials above.
- Stremio: the user's library of films and series. Check whether it exports a file, or whether the library can be read only with the user's sign-in.
- LibraryThing and BookWyrm, from their export files. Check first whether M2's CSV Source is enough.
- Hardcover, whose API needs the user's sign-in, against SPEC §6's rule on credentials.
- Letterboxd diary refresh removes deleted entries (an F8 finding). Today the RSS top-up only adds (§4.3), because the feed holds just the latest 50 entries, so a film deleted from the diary stays in its Pile until a new export ZIP refreshes it. The owner expects Refresh to match the account. A start: remove a film that came only from the feed once it leaves the feed while newer than the feed's oldest entry. Check first whether deleting a diary entry on Letterboxd also unmarks the film as watched, since the diary Pile's rows come from `watched.csv`.
- Services that need the user's sign-in, through the [browser extension](browser-extension.md).
- An owner trial of the newer Sources.

**Previews, Types and Catalogs**

- Previews of TV series, from TMDB. Its `/find` already answers with the series of an IMDb id, but only films are accepted, so a series from M5 or from an IMDb link shows no image. Settle whether series get a Type of their own.
- User-made Types. Today's five are fixed because a Type picks a Catalog (§5.5.2); the "Type?" chip (I5) maps a page's type onto them.
- The "Type?" chip on an Item added by hand that ends with no Type (left open by I7). Such pages get no chip today (§5.5.1), and in the trial no chip appeared at all, so settle first whether the chip should stay.
- Searching for a book by title while adding by hand.
- A local books file made from Open Library's monthly dumps, asked before its API. Trimmed to ISBN, work, title, author, year and cover id it is estimated at 4 GB for every book, or under 1 GB for the 3.4 million works on someone's Open Library shelf. It takes 17.7 GB of downloads to make, on another machine than the server, and the fly.io volume would be extended to hold it (a machine mounts only one). Worth it if the API proves slow or unreliable, or for search over all books.

**Prices**

- Bundle Prices (Humble, Fanatical) from IsThereAnyDeal's `/bundles/v1`, matched by the store URL inside each bundle's link, and a rule for a bundle's tiers (measurements/I6.md §3.6). Humble and Fanatical's own JSON is behind a bot wall, so no per-store provider.
