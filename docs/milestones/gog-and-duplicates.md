# GOG and duplicates

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `G`.

GOG library and wishlist Sources, IGDB catalog entries for games, and Duplicates. SPEC: §3.4, §5.2, §5.5.4, §5.6, §6 (`gog-*`), §7.2, §7.4, §8.4. ADR 0006.

Planned on 2026-12-14 after the I7 trial. The owner chose to never merge Duplicates: every Pile keeps exactly what its Source delivers, and Duplicates share only their placement, so placing one copy of a game takes every copy out of the Piles (ADR 0006). The import merge option, Merge with… and Unmerge are gone. GOG Items use `gog:slug:` keys, so a game from a GOG Source and the same game added by hand share a Target URL. GOG previews stay with the generic provider; IGDB entries are fetched for every Steam and GOG game, mainly to find Duplicates across stores.

G1, G2 and G3 can run in parallel (Server, Shared, Core). G4 waits for G3, G5 for G1 and G2. G6 is built only if G1 finds a public GOG JSON endpoint that takes the Store country; otherwise it is Parked (G1 found `api.gog.com/products/prices`). The owner puts a public GOG profile in `.env` as `GOG_TEST_PROFILE` before G1.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| G1 | [Spike: GOG library and wishlist, product ids, and GOG Prices by country](../build-log/G1.md) | Server | Agent, Human review | I9 | Done |
| G2 | [IGDB client and catalog entries for Steam games](../build-log/G2.md) | Shared | Agent | F4 | Done |
| G3 | [Duplicates in core: Placed covers Duplicates](../build-log/G3.md) | Core | Agent | F4 | Done |
| G4 | [Placed Items on screen: no drag, find the Card, the duplicate marker, and the add box's question](../build-log/G4.md) | Web | Agent | G3 | Done |
| G5 | [GOG library and wishlist Sources](../build-log/G5.md) | Shared | Agent | G1, G2 | Done |
| G6 | [GOG Prices in the Store country](../build-log/G6.md) | Server | Agent | G1 | Done |
| G7 | [Owner trial with GOG and Duplicates](../build-log/G7.md) | Human | Human | G4, G5 | Blocked |
| G8 | [Fix - A GOG wishlist loads when GOG gives the user id as a string](../build-log/G8.md) | Server | Agent | G5 | In progress (step/G8-a-gog-wishlist-loads) |
