# Browser extension

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

A companion extension that brings Items to sortpile from the page the user is on. Nothing is built yet. New steps' IDs start with `E`. SPEC: §4, §6. ADR 0002, ADR 0004.

Both ideas need a new ADR beside ADR 0004 before their first step, since it allows a site's own JSON only for public profiles.

## Open steps

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|

## Ideas

- "Add this page to sortpile" (the owner's idea, 2026-12-22): a button that adds the page the user is looking at, with its title, image and Price, to My pile or a List. The user can set a default Board or List to add to, or the extension can ask every time. It would read only the page it is clicked on, so it could also give previews of stores that refuse the server's fetch. It waited for Sync, which is now built: without it, what the button adds is in one browser only and easily lost. The owner wants it planned (2026-12-29): a planning session comes next, to write the ADR, choose the browsers, and settle how the button hands the page to sortpile when no tab of it is open.
- Importing from services that need the user's sign-in, if [M3](../build-log/M3.md) finds it worthwhile. It would use the session the user already has at the service, keep the credentials away from sortpile's page and server, and hand over only the list of Items, at first as a file that M1's upload reads. It should ask for access to one site at a time and never for cookies. It needs a change to the SPEC §6 rule on credentials. Each service's terms are checked first.
