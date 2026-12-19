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
- Text file and CSV Sources, and CSV Export (moved from milestone I on 2026-12-12: the owner adds URLs by hand for now). A text file Source reads one Item per line, as a multi-line paste does; a CSV Source maps columns (URL, title, rank, tags, price) in a preview dialog, and a row's title would be its preview until a fetched one arrives.
- User-made Types. Today's five are fixed because a Type picks a Catalog (§5.5.2); the "Type?" chip (I5) maps a page's type onto them.
- Bundle Prices (Humble, Fanatical) from IsThereAnyDeal's `/bundles/v1`, matched by the store URL inside each bundle's link, and a rule for a bundle's tiers (measurements/I6.md §3.6). Humble and Fanatical's own JSON is behind a bot wall, so no per-store provider.
- Letterboxd diary refresh removes deleted entries (an F8 finding). Today the RSS top-up only adds (§4.3), because the feed holds just the latest 50 entries, so a film deleted from the diary stays in its Pile until a new export ZIP refreshes it. The owner expects Refresh to match the account. A start: remove a film that came only from the feed once it leaves the feed while newer than the feed's oldest entry. Check first whether deleting a diary entry on Letterboxd also unmarks the film as watched, since the diary Pile's rows come from `watched.csv`.
- A practical way to add a Letterboxd film by hand (found on 2026-12-13, I13). Today a hand-added Letterboxd link gets only its Type and a warning: its page can't be read (ADR 0004), and the watchlist has no feed, so the film shows properly only after a new export upload or a diary entry and a diary refresh. Too slow for everyday use. Ideas to weigh, without guessing from the URL's slug: a TMDB search by typed title in the Item editor, or a new official Letterboxd channel if one opens.
- Stacked Lists (from 2026-12-19): move a List above or below another, so that two or three Lists share one column of the Board, as well as reordering them side by side. Today a Board's Lists are one flat order (`Board.listIds`) in a single row, and a List's drag runs only horizontally. Sized as a medium change, likely two steps: first the model (columns of Lists, or a "stacked under the previous List" flag), the migration of stored Boards and Backups, undo, Export and the layout, with stacking from a List's menu or Alt+↑/↓; then dragging a List above, below and between columns. To settle when planned: how Lists in one column share its height and scroll, within the B8 render budget; the word for a column, which GLOSSARY lists under _Avoid_ for List; and how V's Board sort of Lists and the Initial order treat columns.
- Price across Duplicates (from the G planning, 2026-12-14): a Card shows only its own Item's Price, so the Steam and GOG copies of a game can't be compared. A view of the cheapest copy, or the Duplicates' Prices in the Card's tooltip.
