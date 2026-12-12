# Filtering and sorting

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `V`.

**Unrefined.** This is an outline. It gets real steps in a planning session near the end of milestone I, so that the controls can be designed against real games, films and generic Items.

SPEC: §10, §8.9.

F12 already gives a Pile a search (not saved) and a sort by title, with `Sort`'s first shape in core. Milestone I adds prices, so price becomes a filter and sort field here.

Intended steps:
- Filter model and evaluation in core (fields of §10.1, three-state chips, OR within a field, AND across fields), with tests.
- Board filter bar, List filters and Pile filters, saved and reset, with active-filter counts.
- Sorting and the Initial order: Pile and List sorts, Board sort of Lists, Reset, "Keep this order".
- Drag rules while sorted (§8.9, §10.5).
- Provider tags as a filter field (Steam store tags, TMDB genres).
- Owner trial.
