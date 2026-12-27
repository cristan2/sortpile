# Filtering and sorting

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `V`.

**Partly refined.** V1–V3 were planned on 2026-12-13, ahead of the rest: they fetch and keep the data the filters will use (T2 §4 measured Steam's), and all three are Done. Milestone G was brought ahead of the rest on 2026-12-14. V6–V9, planned on 2026-12-27 at the owner's request, bring forward a first set of filters: six facts about games, on Piles, on the search of all Piles and on Boards. The outline below holds what they leave out, and gets real steps in a later planning session, once the owner has used them. Drop the `**Partly refined.**` marker once the outline is gone.

SPEC: §10, §8.9.

F12 already gives a Pile a search (not saved) and a sort by title, with `Sort`'s first shape in core. Milestone I adds prices, so price becomes a filter and sort field here.

V1 and V2 can run in parallel (Server and Steam, Letterboxd). V3 waits for V2, which touches the same Letterboxd and refresh code. V5, planned on 2026-12-26 with U25, is Parked until range filters and field sorts, still in the outline below, exist. V8 and V9 can run in parallel once V7 is Done.

V4, the List total, was planned on 2026-12-19 at the owner's request, ahead of the rest of the plan. It needs only the Prices of milestone I and the Board's search; V's filters later follow its "what the List shows" rule (§7.6).

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| V1 | [Steam store facts for filtering: platforms, Deck, Early Access, coming soon, kind of product](../build-log/V1.md) | Shared | Agent | I4 | Done |
| V2 | [Letterboxd ratings and likes, kept per Source](../build-log/V2.md) | Shared | Agent | F7 | Done |
| V3 | [User tags, first filled from Letterboxd diary Tags](../build-log/V3.md) | Shared | Agent | V2 | Done |
| V4 | [List total in the List header](../build-log/V4.md) | Shared | Agent | I3b | Done |
| V5 | [Filter and sort by completion time](../build-log/V5.md) | Shared | Agent | U25 | Parked |
| V6 | [Steam store facts: has a demo, supports VR](../build-log/V6.md) | Shared | Agent | V1 | Done |
| V7 | [Filter a Pile's games](../build-log/V7.md) | Shared | Agent | V6 | Done |
| V8 | [Filter the search of all Piles](../build-log/V8.md) | Web | Agent | V7 | In progress (step/V8-filter-the-search-of) |
| V9 | [Filter a Board](../build-log/V9.md) | Shared | Agent | V7 | In progress (step/V9-filter-a-board) |

Intended steps, not yet planned:
- The other fields of §10.1, with OR within a field, and ranges.
- List filters, and the Board's "reset all".
- Sorting and the Initial order: Pile and List sorts, Board sort of Lists, Reset, "Keep this order".
- Drag rules while sorted (§8.9, §10.5).
- Provider tags as a filter field (Steam store tags, TMDB genres).
- Owner trial.
