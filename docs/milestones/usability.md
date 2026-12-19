# Usability

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `U`.

Small UI and UX improvements and additions that stand on their own. Unlike the other milestones, this one is outside the roadmap's order: no other milestone waits on it, and it waits on none, so a step is taken whenever it is Ready. A standalone UI or UX improvement or fix planned from now on gets a U step here, not a step in whichever milestone is open. SPEC: §3.3, §7.4, §7.5, §7.6, §7.7, §7.8, §7.9, §11.5, §13.1.

Planned on 2026-12-19 with the owner. U1 and U2 can run in parallel. U3 waits for U2, which changes the same Card model and face. U4 waits for U1 and U3, so that the list of shortcuts it ships is whole.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| U1 | [Improvement - Ctrl+Enter adds a Card and opens its editor](../build-log/U1.md) | Web | Agent | B4b | In progress (step/U1-ctrl-enter-adds-a) |
| U2 | [Card colours: muted presets and a custom colour](../build-log/U2.md) | Shared | Agent | I16 | In progress (step/U2-card-colours-muted-presets) |
| U3 | [Checked Cards: struck through, muted, and out of the List total](../build-log/U3.md) | Shared | Agent | U2, V4 | Blocked |
| U4 | [Help: every shortcut and gesture, from the boards menu or `?`](../build-log/U4.md) | Web | Agent | U1, U3 | Blocked |
