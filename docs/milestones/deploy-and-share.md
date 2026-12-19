# Deploy and share

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `D`.

**Partly refined.** D1 and D2 were planned on 2026-12-19 at the owner's request, ahead of the rest: a private deploy behind one shared password, so that a few people can try the app. The outline below is what a public app still needs. Drop the `**Partly refined.**` marker once the outline is gone.

sortpile on fly.io, like steam-wishlist-demos, and Share links. SPEC: §12.5, §12.6, §12.7, §13.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| D1 | [Private deploy: one shared password and the fly.io files](../build-log/D1.md) | Server | Agent | — | In progress (step/D1-private-deploy-one-shared) |
| D2 | [First deploy and trial with a few people](../build-log/D2.md) | Shared | Human | D1 | Blocked |

Intended steps, not yet planned:
- Production hardening: the SSRF checks of §12.5 reviewed, request limits, logs without user data.
  - A per-IP rate limit on `/api/previews` (T3 caps the work of one request, not the number of requests).
  - A size cap or eviction for `data/cache.db`, which T3 lets grow with every distinct URL anyone sends.
- Share links: encode, decode, preview and "Import as a new Board".
- Try the Inspector (milestone X) on the deployed app with a temporary `SORTPILE_DEBUG_TOKEN` fly secret, to see how stores answer a datacenter IP, then remove the secret.
- Owner trial of Share links, and the decision whether to open the app to everyone by removing the password. The rate limit and the cache's size cap must be in place first.
