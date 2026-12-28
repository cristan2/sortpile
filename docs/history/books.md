# Books

Frozen on 2026-12-28 as part of the [history](README.md): don't build from it. Open work is in the [backlog](../BACKLOG.md).

Its steps' IDs started with `K`.

Books as Items with a Catalog of their own, Open Library, and Sources for the places where people keep book lists: Goodreads, StoryGraph and Open Library itself. SPEC: §4, §5.2, §5.3, §5.5, §5.6, §6, §7.11, §12. ADR 0002, ADR 0004.

Planned on 2026-12-26 with the owner, moved from [After the prototype](README.md).

The owner's decisions:
- **Open Library's API answers every lookup**, with the server's metadata cache in front. Open Library's monthly dumps are set aside for now (After the prototype).
- **Goodreads and StoryGraph are read from the CSV file the user exports**, as Letterboxd is from its ZIP (ADR 0004). Goodreads has given out no API keys since 2020 and retired its RSS feeds in October 2026, and StoryGraph has no API.

Defaults, as K1 left them:
- Editions of one Open Library work share a catalog entry, so they are Duplicates (§5.6).
- A book with no match is still imported, with the title and author from its row.
- The file is parsed in the browser. Only ISBNs and Goodreads book ids go to the server for a lookup. Reviews and private notes are not imported.

K1 comes first, and needs the owner's Goodreads export. K3 also waits for M1 of [More Sources](more-sources.md), which makes the upload path work for any file; M1 can run alongside K1. K5 needs only K2, so it can run alongside K3.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| K1 | [Spike: Open Library lookups, and the Goodreads and StoryGraph exports](../build-log/K1.md) | Shared | Agent, Human review | — | Done |
| K2 | [Open Library as the books Catalog](../build-log/K2.md) | Shared | Agent | K1 | Done |
| K3 | [Goodreads Source, from its CSV export](../build-log/K3.md) | Shared | Agent | K2, M1 | Done |
| K4 | [StoryGraph Source, from its CSV export](../build-log/K4.md) | Shared | Agent | K3, K6 | Moved to [Sources](../areas/sources.md) |
| K5 | [Open Library reading log Source](../build-log/K5.md) | Shared | Agent | K2 | Done |
| K6 | [Choose which Piles an export refreshes](../build-log/K6.md) | Web | Agent | K3 | Done |
