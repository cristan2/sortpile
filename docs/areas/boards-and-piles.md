# Boards and Piles

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

What the user can do with Boards, Lists, Cards and Piles. How that looks and feels is [UI/UX](ui-ux.md). New steps' IDs start with `B`. SPEC: §3, §7, §8, §9, §11.

## Open steps

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| B11 | [Add all the Items a Pile shows to a List](../build-log/B11.md) | Shared | Agent | — | Ready |
| B12 | [Select several Cards and act on them together](../build-log/B12.md) | Shared | Agent, Human review | B11 | Blocked |
| B13 | [Move the selected Cards to another Board](../build-log/B13.md) | Shared | Agent | B11, B12 | Blocked |
| B14 | [Select several Items in the Piles](../build-log/B14.md) | Shared | Agent | B11, B12 | Blocked |
| B15 | [Merge a List into another](../build-log/B15.md) | Shared | Agent | — | Ready |
| B16 | [Merge a Board into another](../build-log/B16.md) | Shared | Agent | — | Ready |
| B17 | [Two open tabs keep each other's changes](../build-log/B17.md) | Shared | Agent | — | Ready |
| B18 | [Damaged data is repaired](../build-log/B18.md) | Shared | Agent | B17 | Blocked |

## Ideas

Not planned, in no particular order.

- Other bulk operations, as the owner thinks of them. Each acts on many Cards at once, such as a whole List, and is undone in one step (ADR 0006, SPEC §9). One is dragging all the Cards selected with [B12](../build-log/B12.md) at once.
- Piles of the user's own (the owner's request, 2026-12-29). It needs a planning session first. The owner's wishes:
  - Save a List as a Pile, probably with no link between the two afterwards.
  - Merge Piles.
  - Edit Piles on a special Board that shows each Pile as a List.
  - Make and name several Piles that take Items by hand, such as "Articles", for typed links and for pages saved with the [browser extension](browser-extension.md), which then gets a default Pile (SPEC §19.3.4).
  - What stands in the way: a Pile is exactly what its Source delivers, a refresh replaces it, and the user never edits it (GLOSSARY, SPEC §4.1, §4.3). Only My pile takes Items by hand. ADR 0006 keeps Duplicates apart in their Piles.
  - To settle: whether there can be several Piles like My pile; whether merging makes such a Pile or only shows several Piles as one; what a refresh does to a merged Pile; and what an edit of a Source's Pile would mean.
- Sections inside Lists, and Board links (GLOSSARY).
- User tags beyond those V3 brought in.
- Board groups (word to be decided; not "category").
- Revisiting "once per Board".
- CSV Export (SPEC §11.5).
