# Deploy and share

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `D`.

**Unrefined.** This is an outline.

sortpile on fly.io, like steam-wishlist-demos, and Share links. SPEC: §12.5, §12.6, §13.

Intended steps:
- Dockerfile and fly.io config: one machine, a volume for `data/cache.db`, secrets. The region decides the currency of every Price the generic provider reads from a page (§5.7.2); `otp` (Bucharest) matches the owner.
- Production hardening: the SSRF checks of §12.5 reviewed, request limits, logs without user data.
  - A per-IP rate limit on `/api/previews` (T3 caps the work of one request, not the number of requests).
  - A size cap or eviction for `data/cache.db`, which T3 lets grow with every distinct URL anyone sends.
- Share links: encode, decode, preview and "Import as a new Board".
- Try the Inspector (milestone X) on the deployed app with a temporary `SORTPILE_DEBUG_TOKEN` fly secret, to see how stores answer a datacenter IP, then remove the secret.
- Owner trial on the deployed app.
