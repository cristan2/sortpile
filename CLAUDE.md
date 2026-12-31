# CLAUDE.md

sortpile: gather Items from Sources (Steam, GOG, Letterboxd, files, any URL, plain text) into Piles, then distribute them as Cards across the Lists of your Boards. Local-first: user data lives in the browser. A small Node server fetches Sources and previews.

## Read before working

Read these in parts, as the work needs them, not whole:

- [docs/SPEC.md](docs/SPEC.md): the current design and the source of truth. Read the § sections your step cites.
- [GLOSSARY.md](GLOSSARY.md): the domain vocabulary. Use these terms in code, comments and docs, and avoid the words listed under _Avoid_.
- [docs/adr/](docs/adr/): why the hard-to-reverse decisions were made. Don't undo one without a new ADR.
- [docs/BACKLOG.md](docs/BACKLOG.md): what is left to build, by area. Each area's file in `docs/areas/` holds its open steps and its ideas, and each step's details are in `docs/build-log/<ID>.md`.
- [docs/WORKFLOW.md](docs/WORKFLOW.md): how to plan, pick up, work and finish a step.
- `docs/history/` (the milestones the app was first built by) and `docs/grilling/` are history. Don't build from them.

## Working on a step

Follow "How to work a step" in `docs/WORKFLOW.md`:

- Find a Ready step with `npm run step -- ready`, and claim it with `npm run step -- claim <ID>`. From a worktree it commits the claim on `origin/main` and pushes it, so `main` needn't be checked out there.
- Work on its branch, `step/<ID>-<slug>`.
- Finish with the done checklist, which ends with `npm run step -- done <ID>` and an open pull request.
- Never merge your own branch. Don't start a step that isn't Ready.
- Planning a new step (or splitting one): create its `docs/build-log/<ID>.md` and add a row for it in its area's table.
- One step per session: stop when its pull request is open.
- Review a step before its pull request is opened, so that an open pull request is always ready to merge. Follow "Reviewing a step" in `docs/WORKFLOW.md`: commit, have sub-agents review the branch with `/code-review`, fix, run the final tests, then open the pull request. These sub-agents are asked for here: don't wait to be told.

## Rules that are easy to break

- **TypeScript strict, everywhere.**
- **`packages/core` has no browser-only or Node-only code.** The web app and the server both use it.
- **No code ported from Nullboard or steam-wishlist-demos' `board.html`** (ADR 0003). Use them for UX reference only.
- **No scraping** (ADR 0004): official APIs, public JSON endpoints that a service's own site calls, or the user's export files.
- **User data never goes to the server** (ADR 0002). The server keeps only the shared metadata cache and the encrypted copies of Share links, which it can't read (ADR 0011).
- **API keys come only from the environment** (`.env` locally, fly secrets in production). Never write them to code, logs, errors, fixtures or docs, and never commit personal Steam ids.
- **Tests never call real external services.** Replay recorded fixtures.
- **No hard-coded tuning numbers.** Every number SPEC marks *(default)* is a named constant or a setting.
- **Performance and legibility first** (SPEC §1, §14.1): no animations beyond the drag ghost, no UI kit, and the B8 performance tests stay green.
- **Non-commercial** (ADR 0001), with TMDB's attribution (logo and notice) in the About panel (SPEC §1.3).
- **Keep the Source support list true** (SPEC §7.11). A change to what a Source, a pasted link or a file can do (imports, previews, Prices, catalog matches, new sites) also updates `packages/web/src/sourceSupport.ts`. Its test checks only the list's shape, so nothing else catches a stale claim.

## Commands

All of these work.

```
npm install
npm run check          # typecheck + lint + tests: must pass before asking for a merge
npm run e2e            # Playwright tests of the web app (headless Chromium; not part of check). WORKFLOW.md says when to run all of them
npm run dev            # the web app on Vite (T1 adds the server)
npm run dev:debug      # the same in debug mode (SPEC §16.1): a random SORTPILE_DEBUG_TOKEN mounts POST /api/inspect
npm run build:extension  # the browser extension, for Firefox and Chromium (packages/extension/README.md). With -- --dev, for a local sortpile
npm run package:extension  # what Mozilla needs to sign it, in packages/extension/dist
npm run e2e:extension  # its Playwright tests, in the full Chromium
npm run format         # prettier --write
npm run step -- ready | claim <ID> | done <ID> | close <ID> "<reason>"   # the backlog's statuses: list Ready steps, claim one (on main, or pushed to it from a worktree), mark one Done, drop one
```

Releases: the owner types `/release`, which opens a pull request with the changelog's entry and the version, merges it, and runs `npm run release`, which tags, deploys and publishes (SPEC §12.9). Only a release changes `CHANGELOG.md` and the version.

## Environment

Windows 10. Node 26 runs `.ts` files directly. The e2e tests use Playwright's headless shell of Chromium, which `npm run e2e` downloads when it's missing. Don't run them in Edge (`SORTPILE_E2E_CHANNEL=msedge`) without a reason: each run leaks handles in Windows' explorer.exe, which crashes after a few.
