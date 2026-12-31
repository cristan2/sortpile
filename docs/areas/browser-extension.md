# Browser extension

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

A companion extension that brings Items to sortpile from the page the user is on. Nothing is built yet. New steps' IDs start with `E`. SPEC: §18, §19. ADR 0009, ADR 0010.

Decisions that bind the steps:

- The app knows nothing of the extension: it has a neutral entry point, and every setting is the extension's own (the owner, 2026-12-29).
- As unobtrusive as possible. When the defaults answer everything and the Card isn't shown first, only the icon changes.
- Firefox first, then Chrome and Opera.

## Open steps

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| E1 | [Read a page's description of itself in core](../build-log/E1.md) | Shared | Agent | — | In progress (step/E1-page-facts-in-core) |
| E2 | [An Item keeps a captured preview, and a page is added in one operation](../build-log/E2.md) | Shared | Agent | — | In progress (step/E2-an-item-keeps-a) |
| E3 | [The entry point for pages](../build-log/E3.md) | Web | Agent | E2 | Blocked |
| E4 | [The extension saves the open page to My pile](../build-log/E4.md) | Shared | Agent, Human review | E1, E3 | Blocked |
| E5 | [The extension's defaults and its menu](../build-log/E5.md) | Shared | Agent, Human review | E4 | Blocked |
| E6 | [Pages wait while sortpile isn't open](../build-log/E6.md) | Shared | Agent | E5 | Blocked |
| E7 | [The save panel: see and edit the Card before saving](../build-log/E7.md) | Shared | Agent, Human review | E5 | Blocked |
| E8 | [Install the extension for daily use](../build-log/E8.md) | Shared | Agent, Human | E6, E7, U47 | Blocked |

## Ideas

- A default Pile for saved pages (the owner's request, 2026-12-29), once there are [Piles of the user's own](boards-and-piles.md). How it works is settled in SPEC §19.3.4.
- Store listings: Mozilla's, Chrome's, and perhaps Opera's, once the owner has used it for a while. They need a privacy statement and a review.
- Right-clicking a link to save it without opening it. There is no page to read then, so it does no more than pasting the link into sortpile.
- Firefox on Android, which runs extensions.
- Importing from services that need the user's sign-in, if [M3](../build-log/M3.md) finds it worthwhile. It would use the session the user already has at the service, keep the credentials away from sortpile's page and server, and hand over only the list of Items, at first as a file that M1's upload reads. It should ask for access to one site at a time and never for cookies. It needs a change to the SPEC §6 rule on credentials. Each service's terms are checked first. It also needs an ADR of its own: ADR 0009 covers only the one page clicked on.
