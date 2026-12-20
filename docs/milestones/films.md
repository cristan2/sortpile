# Films

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `F`.

Films from Letterboxd with TMDB catalog entries, plus the import options of §5.5, so that games and films can be tested side by side before filtering is built. Letterboxd gives two kinds of Source:

- the watchlist and lists, from the user's export ZIP;
- the diary, which starts from the export ZIP and takes newly logged films from the public RSS feed.

SPEC: §4.3, §5.5, §6 (`letterboxd-zip`, `letterboxd-diary`), §12.2.

F1 to F3 are server work and a spike, and they can run alongside the end of milestone T. The UI-facing steps (F4, F6) wait for the owner's Steam trial (T9), so its findings can change them. F6 can run alongside F2 and F3, and F5 alongside F7.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| F1 | [Spike: Letterboxd export, diary RSS and TMDB exact match](../build-log/F1.md) | Server | Agent, Human review | S2 | Done |
| F2 | [TMDB metadata provider](../build-log/F2.md) | Server | Agent | T3 | Done |
| F3 | [Catalog match endpoint](../build-log/F3.md) | Server | Agent | F1, F2 | Done |
| F4 | [Import options and catalog entries](../build-log/F4.md) | Shared | Agent | F3, F6, T9 | Done |
| F5 | [Item editor overrides and "apply to all"](../build-log/F5.md) | Web | Agent | F4 | Done |
| F6 | [Letterboxd ZIP Sources](../build-log/F6.md) | Web | Agent | F1, T9 | Done |
| F7 | [Letterboxd diary top-up from RSS](../build-log/F7.md) | Shared | Agent | F4, F6 | Done |
| F8 | [Owner trial with films](../build-log/F8.md) | Human | Human | F5, F7 | Done |
| F9 | [Fix - Refreshing from an export no longer looks like adding Sources](../build-log/F9.md) | Web | Agent | F7 | Done |
| F10 | [Fix - Letterboxd Items with a catalog entry but no preview](../build-log/F10.md) | Shared | Agent | F5 | Parked |
| F11 | [Fix - The site label names where the title's link goes](../build-log/F11.md) | Shared | Agent | F5 | Done |
| F12 | [Improvement - Search and sort in a Pile](../build-log/F12.md) | Shared | Agent | F5 | Done |
| F13 | [Fix - Source settings save and apply to all Items](../build-log/F13.md) | Web | Agent | F5 | Done |
| F14 | [Improvement - Pile loading progress, dividers, and closing the open Pile](../build-log/F14.md) | Web | Agent | F12 | Done |
| F15 | [Improvement - A closed Pile shows only its name and Item count](../build-log/F15.md) | Web | Agent | F14 | Done |
| F16 | [Improvement - Hand-added IMDb and Letterboxd links show their film](../build-log/F16.md) | Shared | Agent | F5, I13 | Done |
| F17 | [Fix - Letterboxd review links, lookups asked again, and a clearer warning](../build-log/F17.md) | Shared | Agent | F16 | Done |
| F18 | [Fix - A Letterboxd Item says "Fetching preview…" until its lookup has no answer left to wait for](../build-log/F18.md) | Web | Agent | F17 | In progress (step/F18-a-letterboxd-item-says) |
