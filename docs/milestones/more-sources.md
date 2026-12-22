# More Sources

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `M`.

**Partly refined.** The steps below are the Sources asked for so far. The outline under the table gets real steps as the owner thinks of more. Drop the `**Partly refined.**` marker once the outline is gone.

More places to import Items from, even when the user must first do something outside sortpile, such as running a tool that writes a file. SPEC: §4, §5.2, §5.5, §6 (`text-file`, `csv-file`, `epic-library`), §7.11. ADR 0002, ADR 0004.

Planned on 2026-12-22 with the owner, who moved the text file and CSV Sources here from [After the prototype](after-the-prototype.md) and added the Epic Games library. CSV Export stays there: it is an Export, not a Source.

The owner's decision, for every Source in this milestone: **the user's data and credentials stay on their device** (SPEC §6).
- sortpile never asks for a password, a sign-in code or a token of another service, not even to pass it on.
- A service that needs the user's sign-in is read from a file the user makes on their own machine. The browser parses the file, and it is never uploaded to the server.
- The server is still asked for previews and catalog entries by URL or id, as for every other Source.

So Epic is read from the list that [Legendary](https://github.com/legendary-gl/legendary), an open-source Epic client, writes to a file. Ruled out: running Legendary or calling Epic's launcher API on our server, because it would hold a token that can do far more than read the library.

M1 comes first: it makes the upload path, which only the Letterboxd export uses today, work for any file. M3 can run alongside it, but needs the owner's Legendary list. M2 and M4 both wait for M1 and touch the Add Source dialog, so the second to finish merges the first.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| M1 | [Text file Source, and uploads for any file Source](../build-log/M1.md) | Shared | Agent | — | Ready |
| M2 | [CSV Source with a column mapping](../build-log/M2.md) | Shared | Agent | M1 | Blocked |
| M3 | [Spike: the Epic library from Legendary's list](../build-log/M3.md) | Shared | Agent, Human review | — | Ready |
| M4 | [Epic library Source](../build-log/M4.md) | Shared | Agent | M1, M3 | Blocked |

Intended steps, not yet planned:
- Other Sources, as the owner thinks of them. IMDb CSV, Trakt and itch.io wait in [After the prototype](after-the-prototype.md) until the owner moves them here.
- Owner trial.
