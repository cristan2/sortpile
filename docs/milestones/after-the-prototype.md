# After the prototype

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `A`.

**Unrefined.** Ideas with no steps yet, in no particular order (SPEC §15). The owner decides what moves into a milestone.

- Sections inside Lists, and Board links (GLOSSARY).
- User tags.
- IMDb CSV Source; Trakt Source (the first live film Source).
- Books with Open Library; itch.io.
- Named filter views.
- Board groups (word to be decided; not "category").
- User accounts (managed Postgres or the user's cloud storage); short share links.
- Revisiting "once per Board".
- Full drag mode (a B9 finding): an app-wide setting, stored and never undone like the Piles panel's state. Off, a drag shows the ghost and the drop indicator, as now. On, the Cards or Lists under the ghost move aside to make room for the dragged one, as in Nullboard, and a List's ghost is the whole List, not just its header. Needs a new SPEC §8.8, which today forbids re-rendering the Lists during a drag, and must keep the B8 drag budget.
- Letterboxd diary refresh removes deleted entries (an F8 finding). Today the RSS top-up only adds (§4.3), because the feed holds just the latest 50 entries, so a film deleted from the diary stays in its Pile until a new export ZIP refreshes it. The owner expects Refresh to match the account. A start: remove a film that came only from the feed once it leaves the feed while newer than the feed's oldest entry. Check first whether deleting a diary entry on Letterboxd also unmarks the film as watched, since the diary Pile's rows come from `watched.csv`.
