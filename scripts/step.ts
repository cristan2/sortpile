import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  INDEX,
  claim,
  finish,
  isReady,
  milestoneFiles,
  parseSteps,
  slugOf,
  type PlanFiles,
} from "./build-plan.ts";

/**
 * `npm run step -- <command>`: the build plan's status bookkeeping (docs/BUILD_PLAN.md, "How to
 * work a step"), so that an agent doesn't spend turns reading the tables and editing them by hand.
 *
 *   ready                     list the Ready steps
 *   claim <ID> [--slug <s>]   on a clean, up-to-date main: mark the step In progress, commit that
 *                             alone, and create and switch to its branch step/<ID>-<slug>
 *   done <ID>                 mark the step Done, flip the steps it unblocks to Ready and update the
 *                             milestones' statuses; the change is left uncommitted, to go in the
 *                             step's last commit
 */

const ROOT = join(import.meta.dirname, "..");
const DOCS = join(ROOT, "docs");

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readPlan(): PlanFiles {
  const index = readFileSync(join(DOCS, INDEX), "utf8");
  const files: Record<string, string> = { [INDEX]: index };
  for (const file of milestoneFiles(index))
    files[file] = readFileSync(join(DOCS, file), "utf8");
  return files;
}

/** Writes the files that changed, and returns their paths relative to the repository. */
function writePlan(before: PlanFiles, after: PlanFiles): string[] {
  const changed = Object.keys(after).filter(
    (file) => after[file] !== before[file],
  );
  for (const file of changed)
    writeFileSync(join(DOCS, file), after[file] ?? "");
  return changed.map((file) => `docs/${file}`);
}

function ready(): void {
  const steps = parseSteps(readPlan());
  for (const step of steps.filter(
    (candidate) => candidate.status === "Ready",
  )) {
    console.log(`${step.id}\t${step.owner}\t${step.title}\t(${step.file})`);
  }
  // A status the tables got wrong shows up here rather than being trusted silently.
  for (const step of steps) {
    if (step.status === "Blocked" && isReady(step, steps)) {
      console.log(
        `(${step.id} is marked Blocked but its prerequisites are all Done)`,
      );
    }
  }
}

function claimStep(id: string, slug: string | undefined): void {
  if (git("branch", "--show-current") !== "main") fail("Claim a step on main.");
  if (git("status", "--porcelain") !== "")
    fail("The working tree isn't clean.");
  git("fetch", "-q", "origin", "main");
  if (git("rev-list", "--count", "HEAD..origin/main") !== "0") {
    fail("main is behind origin/main: pull first.");
  }

  const plan = readPlan();
  const wanted = id.toLowerCase();
  const step = parseSteps(plan).find(
    (candidate) => candidate.id.toLowerCase() === wanted,
  );
  if (step === undefined) fail(`No step ${id} in the build plan.`);
  const branch = `step/${step.id}-${slug ?? slugOf(step.title)}`;
  const changed = writePlan(plan, claim(plan, step.id, branch).files);
  git("commit", "-q", "-m", `${step.id}: claim the step`, "--", ...changed);
  git("switch", "-q", "-c", branch);
  console.log(`Claimed ${step.id} (${step.title}) on ${branch}.`);
  console.log(`Its file: docs/build-log/${step.id}.md`);
}

function finishStep(id: string): void {
  const plan = readPlan();
  const result = finish(plan, id);
  const changed = writePlan(plan, result.files);
  console.log(`${result.step.id} marked Done.`);
  console.log(
    result.nowReady.length === 0
      ? "No step became Ready."
      : `Now Ready: ${result.nowReady.join(", ")}.`,
  );
  console.log(
    `Changed, not committed (include in the step's last commit): ${changed.join(", ")}`,
  );
}

const [command, id, ...rest] = process.argv.slice(2);
const slugAt = rest.indexOf("--slug");
const slug = slugAt === -1 ? undefined : rest[slugAt + 1];

try {
  if (command === "ready") ready();
  else if (command === "claim" && id !== undefined) claimStep(id, slug);
  else if (command === "done" && id !== undefined) finishStep(id);
  else
    fail(
      "Usage: npm run step -- ready | claim <ID> [--slug <slug>] | done <ID>",
    );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
