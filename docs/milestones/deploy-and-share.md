# Deploy and share

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `D`.

**Partly refined.** D1 and D2 were planned on 2026-12-19 at the owner's request, ahead of the rest: a private deploy behind one shared password, so that a few people can try the app. D3 to D7 were planned on 2026-12-20, to open the app to anyone with a Steam account (ADR 0007): D3 and D4 can run in parallel, and D5 waits for both, because strangers must not reach a server without limits. The outline below is what is still to plan. Drop the `**Partly refined.**` marker once the outline is gone.

sortpile on fly.io, like steam-wishlist-demos, and Share links. SPEC: §7.10, §12.3, §12.5, §12.6, §12.7, §12.8, §13.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| D1 | [Private deploy: one shared password and the fly.io files](../build-log/D1.md) | Server | Agent | — | Done |
| D2 | [First deploy and trial with a few people](../build-log/D2.md) | Shared | Human | D1 | Ready |
| D3 | [Request limits and a cap on the cache](../build-log/D3.md) | Server | Agent | D1 | Done |
| D4 | [The landing page](../build-log/D4.md) | Web | Agent | D1 | Done |
| D5 | [Sign in through Steam, or with the password](../build-log/D5.md) | Server | Agent | D3, D4 | Done |
| D6 | [The app knows who signed in: profile field, sign out, ended session](../build-log/D6.md) | Web | Agent | D5 | Done |
| D7 | [Open the app to anyone with a Steam account](../build-log/D7.md) | Shared | Human | D2, D6 | Blocked |
| D8 | [Releases: a changelog, a tag, a GitHub release and a deploy](../build-log/D8.md) | Shared | Agent | D1 | In progress (step/D8-releases) |

Intended steps, not yet planned:
- Share links: encode, decode, preview and "Import as a new Board". Someone who hasn't signed in opens one on the landing page, so signing in must not lose the `#share=` fragment (§7.10).
- Try the Inspector (milestone X) on the deployed app with a temporary `SORTPILE_DEBUG_TOKEN` fly secret, to see how stores answer a datacenter IP, then remove the secret.
- Owner trial of Share links.
