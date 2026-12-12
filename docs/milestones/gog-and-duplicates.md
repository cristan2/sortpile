# GOG and duplicates

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `G`.

**Unrefined.** This is an outline.

GOG library and wishlist Sources, IGDB catalog entries for games, and Duplicate handling. SPEC: §5.5, §5.6, §6 (`gog-*`).

Intended steps:
- Spike: GOG wishlist paging, and whether the library endpoint lists the whole library.
- GOG metadata provider (`api.gog.com/products`), with GOG prices, as milestone I does for Steam.
- GOG library Source, and the GOG wishlist Source (with the "only 100 of N" warning if paging stays unsolved).
- IGDB client (Twitch credentials, 4 req/s) and exact catalog entries from Steam appids and GOG ids.
- Duplicates: the import-time merge option, the duplicate marker, Merge with… and Unmerge. They cover Items added by hand too (§5.6.1). T9 found two: a game added by hand that was already on the Steam wishlist, and two Tiny Bookshop Items added by hand, each with a Card on one List.
- Owner trial.
