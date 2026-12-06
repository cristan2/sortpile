# Films

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `F`.

**Unrefined.** This is an outline. It gets real steps in a planning session near the end of milestone T.

Films from Letterboxd with TMDB catalog entries, plus the import options of §5.5 (type, metadata provider, use shared metadata), so that games and films can be tested side by side before filtering is built. SPEC: §5.5, §6 (`letterboxd-zip`), §12.2.

Intended steps:
- TMDB client on the server: details by id, exact-match `/search/movie` (§5.5 rule 4), its rate limit, and TMDB attribution in the UI.
- Catalog entries: `POST /api/catalog/match`, `catalogEntry` on Items, `metadataMode = catalog`.
- Import options in the Add Source dialog and the Item editor, and "apply to all Items of this Pile".
- Letterboxd ZIP Source: unzip in the browser (fflate), choose the watchlist and lists, one Source per choice, "Name (Year)" previews.
- Owner trial with films.
