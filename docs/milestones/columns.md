# Columns

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `C`.

A Board's Lists sit in **Columns**: a Column holds one or more Lists, top to bottom, and the user picks each Column's width. A Column works like the Piles panel: each List can collapse to its header, the open Lists share the Column's height and each scrolls its own Cards, and the Column itself never scrolls. SPEC: §3.2, §7.1, §7.5, §7.6, §8, §9, §10.4, §11.

Planned on 2026-12-21 with the owner, from the "Stacked Lists" idea of [After the prototype](after-the-prototype.md) and the owner's request for resizable widths. C1 changes the model, and the Board looks the same afterwards. C2 and C3 both wait for C1 and can run in parallel, but both touch `BoardView.svelte`, so the second to finish merges the first. C4 waits for C3, so that a stacked List already has its share of the height. C5 waits for C4.

The owner's decisions:
- "Column" is the domain word. "Stack" is not a term: it only describes two or more Lists in one Column.
- A Column's width and whether each List is collapsed are kept on this device only (`localStorage`), as the Inspector's width is: never in Settings, a Backup or an Export, and never undone.
- The height rule of §7.12 (C3): every List shows its header; an open List gets room for its Cards up to a minimum of about 3 compact Cards; spare height is shared equally and each List scrolls past it; when there is too little room, the lowest Lists shrink first, down to their header; the top List shrinks last. Making room is up to the user, by moving Lists to other Columns.
- No limit on Lists per Column. A Board sort arranges Columns by their top List and leaves the order inside each Column alone.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| C1 | [Columns of Lists: the model, its migration, Backup and Export](../build-log/C1.md) | Shared | Agent | — | Done |
| C2 | [Resizable Column widths, kept on this device](../build-log/C2.md) | Web | Agent | C1 | Done |
| C3 | [Collapsible Lists, and stacked Lists sharing a Column's height](../build-log/C3.md) | Web | Agent | C1 | In progress (step/C3-collapsible-lists-and-stacked) |
| C4 | [Stacking Lists from the List menu and Alt+arrows](../build-log/C4.md) | Shared | Agent | C3 | Blocked |
| C5 | [Dragging a List above, below or between Columns](../build-log/C5.md) | Web | Agent | C4 | Blocked |
