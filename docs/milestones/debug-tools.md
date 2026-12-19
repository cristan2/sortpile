# Debug tools

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `X`.

The **Inspector**, a panel shown only in debug mode, where the owner pastes a link and sees everything the server got for it: the requests and their statuses, bot walls, the Preview or error, and every piece of metadata a page or API gave. It tells a store's problem from the app's, and gives raw material for milestone V's filter fields. SPEC: §16, §12.2.

Planned on 2026-12-19 at the owner's request, ahead of V's remaining steps. It works locally (`npm run dev:debug`) and, with a temporary `SORTPILE_DEBUG_TOKEN` secret, on the deployed server; trying it there is a bullet in [Deploy and share](deploy-and-share.md).

X2 and X3 both wait for X1, which sets the inspection's answer shape, and can run in parallel: X2 is server-only, X3 web-only.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| X1 | [The recorder and `POST /api/inspect` for Item links](../build-log/X1.md) | Server | Agent | — | Done |
| X2 | [Source links in the Inspector](../build-log/X2.md) | Server | Agent | X1 | In progress (step/X2-source-links-in-the) |
| X3 | [The Inspector panel](../build-log/X3.md) | Web | Agent | X1 | In progress (step/X3-the-inspector-panel) |
