# Board slice

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `B`.

The first thing the owner can use: Boards, Lists and Cards made from pasted text and URLs, dragged freely, stored in IndexedDB, with undo, Backup and Export. There is no server yet, so URLs show as bare links. My pile is the only Pile. The milestone ends with the owner's trial (B9). Its findings become `Fix - ` or `Improvement - ` steps here, and they may change the course of later milestones before Steam work in the UI starts (T5 depends on B9).

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| B1 | [Domain model and operations](../build-log/B1.md) | Core | Agent | S2 | Done |
| B2 | [Storage: interface, in-memory and IndexedDB](../build-log/B2.md) | Shared | Agent | B1 | Done |
| B3 | [Undo and redo](../build-log/B3.md) | Core | Agent | B1 | Done |
| B4a | [Board shell: Boards and Lists](../build-log/B4a.md) | Web | Agent | B2, B3 | Done |
| B4b | [Cards: face, add box, editor, search](../build-log/B4b.md) | Web | Agent | B4a | Done |
| B5 | [Drag module](../build-log/B5.md) | Web | Agent | B4b | Done |
| B6 | [Piles panel with My pile](../build-log/B6.md) | Web | Agent | B5 | Done |
| B7 | [Backup and Export](../build-log/B7.md) | Shared | Agent | B4a | Done |
| B8 | [Performance test](../build-log/B8.md) | Web | Agent | B6 | Done |
| B9 | [Owner trial of the slice](../build-log/B9.md) | Shared | Human | B6, B7, B8 | Ready |
| B10 | [Improvement - Ctrl+click deletes an Item everywhere](../build-log/B10.md) | Web | Agent | B6 | In progress (step/B10-ctrl-click-delete-item) |
