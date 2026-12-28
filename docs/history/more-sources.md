# More Sources

Frozen on 2026-12-28 as part of the [history](README.md): don't build from it. Open work is in the [backlog](../BACKLOG.md).

Its steps' IDs started with `M`.

The steps below are the Sources asked for so far. The outline under the table gets real steps as the owner thinks of more.

More places to import Items from, even when the user must first do something outside sortpile, such as running a tool that writes a file. SPEC: §4, §5.2, §5.5, §6 (`text-file`, `csv-file`, `epic-library`, `imdb-csv`), §7.11. ADR 0002, ADR 0004.

Planned on 2026-12-22 with the owner, who moved the text file and CSV Sources here from [After the prototype](README.md) and added the Epic Games library. CSV Export stays there: it is an Export, not a Source.

The owner's decision, for every Source in this milestone: **the user's data and credentials stay on their device** (SPEC §6).
- sortpile never asks for a password, a sign-in code or a token of another service, not even to pass it on.
- A service that needs the user's sign-in is read from a file the user makes on their own machine. The browser parses the file, and it is never uploaded to the server.
- The server is still asked for previews and catalog entries by URL or id, as for every other Source.

So Epic is planned to be read from the list that [Legendary](https://github.com/legendary-gl/legendary), an open-source Epic client, writes to a file. M3 compares that with a browser extension that reads Epic's own account pages. Ruled out: running Legendary or calling Epic's launcher API on our server, because it would hold a token that can do far more than read the library.

M1 comes first: it makes the upload path, which only the Letterboxd export uses today, work for any file. M3 can run alongside it, but needs the owner's Legendary list. M2 and M4 both wait for M1 and touch the Add Source dialog, so the second to finish merges the first. M5, planned on 2026-12-28, needs only M1; it touches the CSV reader and the Source support list, as M2 does.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| M1 | [Text file Source, and uploads for any file Source](../build-log/M1.md) | Shared | Agent | — | Done |
| M2 | [CSV Source with a column mapping](../build-log/M2.md) | Shared | Agent | M1 | Moved to [Sources](../areas/sources.md) |
| M3 | [Spike: the Epic library, from Legendary's list or Epic's own pages](../build-log/M3.md) | Shared | Agent, Human review | — | Moved to [Sources](../areas/sources.md) |
| M4 | [Epic library Source](../build-log/M4.md) | Shared | Agent | M1, M3 | Moved to [Sources](../areas/sources.md) |
| M5 | [IMDb Source, from its CSV exports](../build-log/M5.md) | Shared | Agent | M1 | Done |
