# UI/UX

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

How the app looks and feels. A new or changed operation goes in [Boards and Piles](boards-and-piles.md) instead. New steps' IDs start with `U`. SPEC: §7, §8, §14.

## Open steps

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| U6 | [Improvement - Checked Cards recede: dimmer text on a grey background](../build-log/U6.md) | Shared | Agent | U3, U5 | Ready |
| U43 | [Improvement - A Pile row's title links to its page](../build-log/U43.md) | Shared | Agent | — | Ready |
| U44 | [Improvement - The Piles panel casts a shadow on the Board](../build-log/U44.md) | Shared | Agent | — | Ready |
| U45 | [Improvement - The texts say what stays safe: the original Sources, and a deleted Board's Items](../build-log/U45.md) | Shared | Agent | — | Ready |
| U51 | [Improvement - A Card's note opens from its icon](../build-log/U51.md) | Web | Agent | — | Ready |
| U53 | [Improvement - A dialog's buttons don't wrap, and "Delete list…" has shorter ones](../build-log/U53.md) | Web | Agent | — | In progress (step/U53-dialog-buttons-keep-their-width) |

## Ideas

Not planned, in no particular order.

- A UI revamp and a visual redesign (the owner's request, 2026-12-28). It needs a planning session first. SPEC §1 and §14.1 hold until then: legible and fast, no animations beyond the drag ghost, no UI kit.
  - The owner's aim (2026-12-29): the app stays plain, but gets more consistent, with some visual accents or colours that make it easier to read and more pleasant to look at. No direction is chosen yet.
  - For the session, in order:
    1. Go through the screens with the owner, in both themes and on a phone. List what is inconsistent (spacing, type sizes, buttons, icons, menus, dialogs) and what is hard to read.
    2. Draw two or three directions for the same Board, all of them plain, for the owner to pick from or mix.
    3. Settle what accents and colours are for, beside the Card, List and Pile colours the user picks (§7.7), and whether §1's "no visual flourishes" needs new words.
    4. Split the work into steps: the shared tokens in `theme.css` first, then the Cards, the Lists, the Piles panel, and the menus and dialogs.
  - It overlaps with [U6](../build-log/U6.md), [U44](../build-log/U44.md) and [U46](../build-log/U46.md). The session takes in those still open, and keeps the look of those already built unless the owner says otherwise.
- Move the commands for the open Board out of the main menu (the owner's request, 2026-12-30): "Export board: Markdown", "Export board: Text" and "Share board…" ([D11](../build-log/D11.md)). Everything else in that part of the menu is for the whole app.
  - To settle: where they go, such as a small menu beside the Board's name, and how it fits the top bar on a phone, which already takes two lines (§7.1).
- Full drag mode (a B9 finding): an app-wide setting, stored and never undone like the Piles panel's state. Off, a drag shows the ghost and the drop indicator, as now. On, the Cards or Lists under the ghost move aside to make room for the dragged one, as in Nullboard, and a List's ghost is the whole List, not just its header. Needs a new SPEC §8.8, which today forbids re-rendering the Lists during a drag, and must keep the B8 drag budget.
