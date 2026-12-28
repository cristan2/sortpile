# sortpile backlog

What is left to build, for agents and the human owner. The app has been in use since version 0.0.1 (2026-12-21), so this isn't a roadmap: it is a list of areas that each get new features and improvements for as long as the app lives.

- How to plan, pick up, work and finish a step: [WORKFLOW.md](WORKFLOW.md).
- How the app works today: [SPEC.md](SPEC.md). What each version brought: [CHANGELOG.md](../CHANGELOG.md).
- How it was built up to now: [history/](history/).

## Next

What the owner wants next, in order. When it is empty, any Ready step will do (`npm run step -- ready`).

Nothing chosen yet.

## Areas

Each area's file holds its open steps, its ideas and the decisions that bind its future steps. New steps take the area's letter and the next free number in [build-log/](build-log/).

| Area | Letter | What goes in it |
|---|---|---|
| [Boards and Piles](areas/boards-and-piles.md) | B | What the user can do with Boards, Lists, Cards and Piles: moving, bulk operations, locking, undo, Backup and Export |
| [UI/UX](areas/ui-ux.md) | U | How the app looks and feels: visual design, layout, phone and touch, onboarding, accessibility, speed on screen |
| [Sources, previews and Prices](areas/sources.md) | M | Where Items come from and what is known about them: Sources, Types, Catalogs, previews, Prices, Duplicates |
| [Filtering and sorting](areas/filtering-and-sorting.md) | V | Filters, sorts, and the facts they use |
| [Server, deploy and sync](areas/server-deploy-and-sync.md) | D | The server and its limits, releases, signing in, Share links, Sync, debug tools |
| [Browser extension](areas/browser-extension.md) | E | The companion extension |

A step that fits both Boards and Piles and UI/UX goes in the first when it adds or changes an operation, and in the second when the operation stays the same and only its look or handling changes.
