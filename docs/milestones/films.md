# Films

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `F`.

Films from Letterboxd with TMDB catalog entries, plus the import options of §5.5, so that games and films can be tested side by side before filtering is built. Letterboxd gives two kinds of Source:

- the watchlist and lists, from the user's export ZIP;
- the diary, which starts from the export ZIP and takes newly logged films from the public RSS feed.

SPEC: §4.3, §5.5, §6 (`letterboxd-zip`, `letterboxd-diary`), §12.2.

F1 to F3 are server work and spikes, and they can run alongside the end of milestone T. The UI-facing steps (F4, F6) wait for the owner's Steam trial (T9), so its findings can change them. F6 can run alongside F2 and F3, and F5 alongside F7.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| F1 | [Spike: Letterboxd export and diary RSS](../build-log/F1.md) | Server | Agent, Human review | S2 | Done |
| F1b | [Spike: TMDB exact match](../build-log/F1b.md) | Server | Agent, Human review | F1 | Ready |
| F2 | [TMDB metadata provider](../build-log/F2.md) | Server | Agent | T3 | Ready |
| F3 | [Catalog match endpoint](../build-log/F3.md) | Server | Agent | F1b, F2 | Blocked |
| F4 | [Import options and catalog entries](../build-log/F4.md) | Shared | Agent | F3, F6, T9 | Blocked |
| F5 | [Item editor overrides and "apply to all"](../build-log/F5.md) | Web | Agent | F4 | Blocked |
| F6 | [Letterboxd ZIP Sources](../build-log/F6.md) | Web | Agent | F1, T9 | Blocked |
| F7 | [Letterboxd diary top-up from RSS](../build-log/F7.md) | Shared | Agent | F4, F6 | Blocked |
| F8 | [Owner trial with films](../build-log/F8.md) | Human | Human | F5, F7 | Blocked |
