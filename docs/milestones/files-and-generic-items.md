# Files and generic Items

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `I`.

**Unrefined.** This is an outline. It gets real steps in a planning session near the end of milestone F.

Text and CSV Sources, better previews for any URL (products from online stores, for gift lists), prices, and the remedies for failed previews. It comes before Filtering and sorting (V) because gift lists need generic Items and prices first; F12 brought V's Pile search and title sort forward. SPEC: §5.3, §5.4, §6 (`text-file`, `csv-file`), §11.5.

The owner wants the preview of a generic Item most. Many large stores block automated fetches, and ADR 0004 rules out getting around that, so their pages give only the URL's bare preview, or none. That is expected, not a bug.

Intended steps:
- Text file Source.
- CSV Source with column mapping.
- Generic provider: JSON-LD product data and better fallbacks.
- Prices: Steam games' prices from the Steam provider (price "at last refresh"), and a manual price on any Item in the Item editor. A price depends on the country, while the metadata cache is shared, so the design must say whose country a cached price is for. Generic Items take a manual price; reading one from a page's JSON-LD is optional. GOG prices come with milestone G.
- Item editor: custom Metadata URL, manual preview, and the "no preview" indicator.
- CSV Export.
- Owner trial with a gift list, on a Board that mixes games, films and generic Items, noting what to filter or sort by for milestone V (moved here from F8).
