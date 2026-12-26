# Filtering and sorting

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `V`.

**Partly refined.** V1–V3 were planned on 2026-12-13, ahead of the rest: they fetch and keep the data the filters will use (T2 §4 measured Steam's), and all three are Done. Milestone G was brought ahead of the rest on 2026-12-14. The outline below gets real steps in a planning session near the end of milestone G, so that the controls can be designed against real games, films and generic Items, GOG's and Duplicates included. Drop the `**Partly refined.**` marker once the outline is gone.

SPEC: §10, §8.9.

F12 already gives a Pile a search (not saved) and a sort by title, with `Sort`'s first shape in core. Milestone I adds prices, so price becomes a filter and sort field here.

V1 and V2 can run in parallel (Server and Steam, Letterboxd). V3 waits for V2, which touches the same Letterboxd and refresh code. V5, planned on 2026-12-26 with U25, is Parked until the filters and sorts of the outline below exist.

V4, the List total, was planned on 2026-12-19 at the owner's request, ahead of the rest of the plan. It needs only the Prices of milestone I and the Board's search; V's filters later follow its "what the List shows" rule (§7.6).

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| V1 | [Steam store facts for filtering: platforms, Deck, Early Access, coming soon, kind of product](../build-log/V1.md) | Shared | Agent | I4 | Done |
| V2 | [Letterboxd ratings and likes, kept per Source](../build-log/V2.md) | Shared | Agent | F7 | Done |
| V3 | [User tags, first filled from Letterboxd diary Tags](../build-log/V3.md) | Shared | Agent | V2 | Done |
| V4 | [List total in the List header](../build-log/V4.md) | Shared | Agent | I3b | Done |
| V5 | [Filter and sort by completion time](../build-log/V5.md) | Shared | Agent | U25 | Parked |

Intended steps, not yet planned:
- Filter model and evaluation in core (fields of §10.1, three-state chips, OR within a field, AND across fields), with tests.
- Board filter bar, List filters and Pile filters, saved and reset, with active-filter counts.
- Sorting and the Initial order: Pile and List sorts, Board sort of Lists, Reset, "Keep this order".
- Drag rules while sorted (§8.9, §10.5).
- Provider tags as a filter field (Steam store tags, TMDB genres).
- Owner trial.
