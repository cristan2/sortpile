---
name: release
description: Draft the next version's changelog and open its pull request, for you to review, merge and publish with `npm run release`.
argument-hint: "[patch | minor | major | <version>]"
disable-model-invocation: true
---

# Draft a release

Opens a pull request that holds only the version and its changelog entry. The owner's merge approves it, and the owner then publishes with `npm run release` (SPEC §12.9). A release is not a step of the backlog: claim nothing.

1. **Branch.** With a clean working tree, run `git fetch --tags origin main`. The last release is the newest `v*` tag that has a GitHub release (`gh release list`).

   Check that the version `origin/main` sets in `packages/core/src/index.ts` is that last release. When it is newer, it was merged but never published: stop, and ask the owner to run `npm run release` first, which also continues a release that stopped halfway. Only when the owner says that version can't be released, draft the one after it instead: its entry replaces the unpublished one, keeping those bullets and adding what was merged since.

   The argument is `$ARGUMENTS`. It gives the new version, counted from the version `origin/main` sets:
   - `patch`, or no argument: raise the last number by one (0.1.3 → 0.1.4).
   - `minor`: raise the middle number by one and set the last to 0 (0.1.3 → 0.2.0).
   - `major`: raise the first number by one and set the others to 0 (0.1.3 → 1.0.0).
   - A version, such as `0.4.0`: use it as it is. It must be higher than the one `origin/main` sets.

   For anything else, stop and ask the owner which version they mean.

   Create `release/<version>` from `origin/main`. When that branch or its pull request exists already, continue it: merge `origin/main` into it and revise the entry.

2. **Collect.** List everything on main since the last release: `git log --first-parent --format='%h %s | %b' v<last>..origin/main`. Read each pull request with `gh pr view <number>`, and each commit made straight on main. Sort every one into *visible* (someone using the app would notice it) or *internal* (plans, docs, refactors, tests, tools). When a pull request doesn't say what the user sees, read its diff or the SPEC section it cites. Done when every line of the log is in one of the two.

3. **Write** the entry at the top of `CHANGELOG.md`, under `## <version> (<today, YYYY-MM-DD>)`, for a *casual reader*: someone who uses sortpile and has never seen its code.
   - One bullet for each thing the reader can now do or will notice, not for each pull request: several that built one feature make one bullet, and a fix to something new in this version belongs to that feature's bullet.
   - Sort the bullets under these headings, in this order, and leave out a heading with no bullets:
     - `### New features`: something the reader couldn't do before.
     - `### Sources`: a new place to import from, then changes to what an existing one can do.
     - `### Improvements`: something the reader already had that now looks or works differently. Visual changes come first. Start a bullet with "Changed:" when something moved or works in a way the reader must relearn, or was removed.
     - `### Fixes`: something that was broken, a Source included, named by the problem the reader saw.
   - Give each bullet one heading only, and start each section with what matters most to the reader.
   - Use the app's own words for things, as its menus and Help do. Say where to find a new feature when it isn't obvious.
   - Leave out step IDs, pull request numbers, file names and how it was built.
   - When the reader must do something, such as reload every browser that syncs, say so in a short paragraph above the first heading, starting with "**Before you update:**". Otherwise leave it out.
   - When everything is internal, write one line, with no headings, saying that this version changes nothing visible.
   - Leave the older entries as they are, including those without headings.

4. **Set the version** in `packages/core/src/index.ts`, and run `npm run check`, which fails when it and the changelog's newest entry differ. Then run the full `npm run e2e`: steps run only the e2e tests they need, so this is where everything merged since the last release is tested together. When a test fails, run it again alone. If it still fails, stop and tell the owner.

5. **Open the pull request**, titled `Release <version>`, with these two files as its only changes. Its body lists every item of step 2: the visible ones with the bullet each went into, and the internal ones left out. That is how the owner checks that nothing is missing. Give the owner the entry's text and the pull request's link, and say that after merging it, `npm run release` publishes it. The review is the owner's own: run no `/code-review`.
