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
| B19 | [Own piles in the data](../build-log/B19.md) | Core | Agent | — | In progress (step/B19-own-piles-in-the) |
| B20 | [Make and name Own piles](../build-log/B20.md) | Web | Agent | B19 | Blocked |
| B21 | [The default Pile, and a Board's own](../build-log/B21.md) | Shared | Agent | B20 | Blocked |
| B22 | [Move Items between Own piles](../build-log/B22.md) | Shared | Agent | B20 | Blocked |

## Ideas

Not planned, in no particular order.

- Other bulk operations, as the owner thinks of them. Each acts on many Cards at once, such as a whole List, and is undone in one step (ADR 0006, SPEC §9). One is dragging all the Cards selected with [B12](../build-log/B12.md) at once.
- More for Own piles (the owner's requests, 2026-12-29), once [B19](../build-log/B19.md) to [B22](../build-log/B22.md) are done:
  - Save a List as an Own pile, probably with no link between the two afterwards. To settle: what happens to an Item that a Source delivers, or that is in another Own pile already, as an Item is in one Own pile at most.
  - Merge one Own pile into another. A Source's Pile stays out of it: a refresh replaces what it holds.
  - Edit Piles on a special Board that shows each Pile as a List. To settle: what an edit of a Source's Pile would mean, as the user never edits one (SPEC §4.1, §4.3).
- Sections inside Lists, and Board links (GLOSSARY).
- User tags beyond those V3 brought in.
- Board groups (word to be decided; not "category").
- Revisiting "once per Board".
- CSV Export (SPEC §11.5).
