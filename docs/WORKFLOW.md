# How to work on sortpile

The working rules, for agents and the human owner. What is left to build is in the [backlog](BACKLOG.md), the design in [SPEC.md](SPEC.md) (§ references point there), the vocabulary in [GLOSSARY.md](../GLOSSARY.md), and the reasons in [docs/adr/](adr/). [history/](history/) and [grilling/decisions.md](grilling/decisions.md) are history: don't build from them.

## Where things are written

- **An area** is a part of the app that keeps getting work, so it is never done. Its file in [areas/](areas/) holds only what is still ahead: its open steps, its ideas, and the decisions that bind new steps. The [backlog](BACKLOG.md) lists the areas, their letters and which one a step goes in.
- **A step** is one focused change. Its own file, [build-log/](build-log/)`<ID>.md`, holds its Goal, Model, Where to look, Do, Done when and Notes. While it is open, it also has a row in its area's table, the only place its status is written. When it ends, the row goes and the step's file says how it ended.
- **An idea** is a bullet in its area's file, with what is already known or decided about it. It isn't promised and can't be picked up.
- **"Next"** in the backlog is the owner's order of what they want soon. Only the owner decides what is in it.

Read a step's file only for the step you are working on, a step it depends on, or code it wrote that you need to understand. Read an area's file only for the area you are working in.

## Planning a step

1. Pick its area, and its ID: the area's letter and the next free number in `build-log/`. A step keeps its ID for good, even when it changes area.
2. Create `build-log/<ID>.md`, as "Writing a step's file" says below.
3. Add its row to the area's table, Ready or Blocked. "Depends on" names steps by ID, from any area, or is `—`.
4. When it comes from an idea, remove the idea, or cut it down to what the step leaves out.

An idea that is still vague gets a planning session with the owner first, which turns it into steps.

## How to work a step

**An open step's status:**

| Status | Meaning |
|---|---|
| **Ready** | Every step in "Depends on" is Done. Can be picked up. |
| **Blocked** | At least one prerequisite isn't Done. |
| **In progress** | Someone is on it. Written as `In progress (step/<ID>-<slug>)` with the branch name, so two agents never take the same step. |

**How a step ends**, on the line under its file's title:

| Line | Meaning |
|---|---|
| `**Done:** <date>` | Merged into `main`. |
| `**Closed:** <date>. <reason>` | Dropped by the owner: not needed any more, not reproduced, or gone back to being an idea. `npm run step -- close <ID> "<reason>"` writes it and removes the row. It is never reopened: plan a new step instead. |

**Parallel work.** Steps that are Ready at the same time don't depend on each other, so separate agents can take them, each on its own branch. The **Track** column says which part of the code a step mostly touches (`Core`, `Web`, `Server`, `Shared`). Two Ready steps on different tracks rarely conflict.

**Picking up a step:**

1. `npm run step -- ready` lists the Ready steps. Unless the owner named one, take the first in the backlog's "Next", or else any whose owner fits you (Agent or Human).
2. With a clean working tree, run `npm run step -- claim <ID>`. It sets the step to `In progress (step/<ID>-<slug>)`, commits that change alone on `main`, and creates and switches to the branch. On `main` itself it must be up to date, and the commit stays local. Anywhere else, such as a worktree while `main` is checked out in another, it commits on a detached `origin/main` and pushes that to `main`. Pass `--slug <slug>` when the one it makes from the title is poor.
3. Read the step's file (`build-log/<ID>.md`) and its § references in SPEC.md, then do the work.
4. If the step turns out too big for one session (roughly one focused change, a few hundred lines plus tests), stop and split it into sub-steps (`B11a`, `B11b`) before continuing: a file and a table row for each.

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
- [ ] `npm run step -- done <ID>` run, and its change to the area file and the step's file included in the step's last commit.
- [ ] The pull request opened. Then, in a fresh session on a model at least as strong as the one that implemented the step, `/code-review` against `main`, with its findings fixed or listed in the pull request with a reason. The review runs in the step's worktree, and is sized to the change: one pass without sub-agents for a small one (see `CLAUDE.md`).

The human owner reviews the branch and merges it into `main`. Agents don't merge their own branches.
