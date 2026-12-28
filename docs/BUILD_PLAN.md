# sortpile build plan

The steps that build sortpile, for agents and the human owner. The design lives in [SPEC.md](SPEC.md) (§ references point there), the vocabulary in [GLOSSARY.md](../GLOSSARY.md), and the reasons in [docs/adr/](adr/). [grilling/decisions.md](grilling/decisions.md) is history: don't build from it.

**Keep this file small.** It holds the working rules and the milestones' contents table, nothing else.

- Each milestone has its own file in [milestones/](milestones/), holding its intro and its table of steps. That table is the only place a step's status is written. The intro says which letter its steps' IDs start with.
- Each step has its own file, [build-log/](build-log/)`<ID>.md`, holding its Goal, Model, Where to look, Do, Done when and Notes. Its table row links there.
- A new step (including a split sub-step) gets its file and its row in its milestone's table when it is planned. A new milestone gets its file and a row in the table below. Never write a step's details in this file or in a milestone file.
- A standalone UI or UX improvement or fix, one that no milestone waits on, gets a step in [U: Usability](milestones/usability.md), which stands outside the roadmap's order.
- An **unrefined** milestone has an outline of intended steps instead of a table. It is turned into real steps in a planning session when the milestones before it are nearly done, so that it can absorb what the owner learned from testing.

Read a step's file only for the step you are working on, a step it depends on, or code it wrote that you need to understand. Read a milestone file only for the milestone you are working in.

## Milestones

| Milestone | Status | Steps |
|---|---|---|
| [S: Setup](milestones/setup.md) | done | 2/2 |
| [B: Board slice](milestones/board-slice.md) | done | 11/11 |
| [T: Server and Steam](milestones/server-and-steam.md) | done | 10/10 |
| [F: Films](milestones/films.md) | blocked | 17/18 |
| [I: Files and generic Items](milestones/files-and-generic-items.md) | ready | 17/18 |
| [G: GOG and duplicates](milestones/gog-and-duplicates.md) | ready | 7/8 |
| [V: Filtering and sorting](milestones/filtering-and-sorting.md) | blocked | 8/9* |
| [U: Usability](milestones/usability.md) | ready | 32/33 |
| [X: Debug tools](milestones/debug-tools.md) | done | 3/3 |
| [D: Deploy and share](milestones/deploy-and-share.md) | ready | 6/8* |
| [C: Columns](milestones/columns.md) | done | 5/5 |
| [M: More Sources](milestones/more-sources.md) | ready | 2/5* |
| [K: Books](milestones/books.md) | ready | 5/6 |
| [Y: Sync](milestones/sync.md) | done | 2/2 |
| [L: Bulk operations](milestones/bulk-operations.md) | partly refined | 1/1* |
| [A: After the prototype](milestones/after-the-prototype.md) | unrefined | — |

A milestone is **done** when every step in it is Done, **ready** when at least one step is Ready or In progress, **blocked** when it has steps but none of them can be picked up, **partly refined** when every step it has is Done but its intro says `**Partly refined.**` because an outline of steps is still to plan, and **unrefined** when it is an outline with no steps yet. **Steps** counts its Done steps out of all its steps (`3/4`), leaving out rows marked "Moved to …"; a `*` (`4/4*`) means its intro says `**Partly refined.**`, so more steps are still to plan, and `—` means it has no steps yet. `npm run step -- done` keeps both columns up to date.

## How to work a step

**Statuses** (a milestone's table is the only place a step's status is written):

| Status | Meaning |
|---|---|
| **Ready** | Every step in "Depends on" is Done. An entry `group <file>` names a whole milestone by its file name (`group board-slice`) and means every step of it. Can be picked up. |
| **Blocked** | At least one prerequisite isn't Done. |
| **In progress** | Someone is on it. Written as `In progress (step/<ID>-<slug>)` with the branch name, so two agents never take the same step. |
| **Done** | Merged into `main`. |
| **Parked** | Set aside by the owner until something changes, such as a problem seen again. Not picked up. Its Notes say what would make it Ready again. |
| **Moved to …** | Kept in its old table only so the numbering has no gap. The step lives, with its real status, in the milestone named. |

**Parallel work.** Steps that are Ready at the same time don't depend on each other, so separate agents can take them, each on its own branch. The **Track** column says which part of the code a step mostly touches (`Core`, `Web`, `Server`, `Shared`). Two Ready steps on different tracks rarely conflict.

**Picking up a step:**

1. `npm run step -- ready` lists the Ready steps. Pick one whose owner fits you (Agent or Human).
2. With a clean working tree, run `npm run step -- claim <ID>`. It sets the step to `In progress (step/<ID>-<slug>)`, commits that change alone on `main`, and creates and switches to the branch. On `main` itself it must be up to date, and the commit stays local. Anywhere else, such as a worktree while `main` is checked out in another, it commits on a detached `origin/main` and pushes that to `main`. Pass `--slug <slug>` when the one it makes from the title is poor.
3. Read the step's file (`build-log/<ID>.md`) and its § references in SPEC.md, then do the work.
4. If the step turns out too big for one session (roughly one focused change, a few hundred lines plus tests), stop and split it into sub-steps (`B4a`, `B4b`) before continuing: a file and a table row for each.

**One step per session.** End the session when the step's pull request is open. The review and its fixes go in a fresh session: the pull request and the step's file hold everything it needs.

**Writing a step's file:**

- **Goal:** one or two sentences on what the owner can do afterwards, with its § references.
- **Model:** the model suggested for the session that implements it, with a few words on why. Sonnet for a step whose Where to look and Do list leave little to decide. Opus for a step with design left in it.
- **Where to look:** the files the step touches, one line each. List the files of earlier steps that it must not break. The implementer corrects this in **Notes** when it was wrong or incomplete.
- **Do:** a numbered list, one instruction per item, each starting with a verb. Group items under a bold label when the list is long.
- **Conditions and reasons inline:** an instruction says when it applies and, where it could be misread, why. The reason is what lets the implementer handle a case the step doesn't name.
- **Done when:** a checklist of items that can each be tested.
- **Notes:** what a later reader can't get from the code: decisions and their reasons, deviations from the Do list, open review findings, questions for the owner, and what dependent steps must know.
  - Write one line per Note: the fact or decision, with its reason as a clause. Aim for about 200 words in all.
  - Keep a Note only if it stays useful once the code exists: a choice between plausible alternatives, a constraint that shaped the code, a contract a later step relies on, or an open question.
  - Leave out what the code, its doc comments or the pull request already say: what was built, how it works, measurements, and review findings that were fixed. Put an explanation of how something works in a doc comment, where it stays next to the code.
- **Words:** only the terms of `GLOSSARY.md`, the same word for the same thing every time.

**Done checklist**, for every step before asking for a merge:

- [ ] `npm run check` passes (typecheck, lint, tests). Run it once at the end. While working, run only the tests of the code you changed.
- [ ] Spec coverage: re-read every § reference of the step in SPEC.md. In the pull request, list each requirement with where it's met, or why it isn't. Every *(default)* number must be a named constant or a setting.
- [ ] `GLOSSARY.md` updated if a domain term was added or changed.
- [ ] An ADR in `docs/adr/` if a decision is hard to reverse, surprising without context, *and* a real trade-off.
- [ ] `SPEC.md` updated if the design changed.
- [ ] Any deviation (a swapped library, a changed default, a dropped detail) written in the **Notes** of the step's file.
- [ ] `npm run step -- done <ID>` run, and its change to the milestone file and this file included in the step's last commit.
- [ ] The pull request opened. Then, in a fresh session on a model at least as strong as the one that implemented the step, `/code-review` against `main`, with its findings fixed or listed in the pull request with a reason. The review runs in the step's worktree, and is sized to the change: one pass without sub-agents for a small one (see `CLAUDE.md`).

The human owner reviews the branch and merges it into `main`. Agents don't merge their own branches.
