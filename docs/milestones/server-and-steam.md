# Server and Steam

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `T`.

The server with its metadata cache, previews on Cards, Sources and their Piles, and the two Steam Sources. T1 to T4 are server work that doesn't depend on the board slice, so it can run alongside milestone B. The UI-facing steps (T5 onwards) wait for the owner's trial of the slice (B9).

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| T1 | [Server scaffold and metadata cache](../build-log/T1.md) | Server | Agent | S2 | In progress (step/T1-server-scaffold-and-metadata) |
| T2 | [Spike: Steam GetItems and wishlist tags](../build-log/T2.md) | Server | Agent, Human review | S2 | Ready |
| T3 | [Previews endpoint and the generic provider](../build-log/T3.md) | Server | Agent | T1 | Blocked |
| T4 | [Steam metadata provider](../build-log/T4.md) | Server | Agent | T2, T3 | Blocked |
| T5 | [Sources and Piles](../build-log/T5.md) | Shared | Agent | B9, T3 | Blocked |
| T6 | [Steam wishlist Source](../build-log/T6.md) | Shared | Agent | T4, T5 | Blocked |
| T7 | [Steam library Source](../build-log/T7.md) | Shared | Agent | T6 | Blocked |
| T8 | [Previews on Cards and Piles](../build-log/T8.md) | Web | Agent | T3, T5 | Blocked |
| T9 | [Owner trial with Steam](../build-log/T9.md) | Shared | Human | T6, T7, T8 | Blocked |
