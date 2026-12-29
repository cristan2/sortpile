import { execFileSync, execSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  compareVersions,
  newestRelease,
  parseChangelog,
  tagOf,
  versionIn,
  versionLine,
} from "./changelog.ts";

/**
 * `npm run release` (SPEC §12.9): releases the version that `origin/main` sets, once the pull request
 * with its changelog entry is merged. In order, it builds the web app, runs the checks, tags the commit that set the
 * version, deploys that commit to fly.io, waits until the app answers with the version, and publishes
 * the GitHub release, last so that it never announces a version that isn't live. Each part is skipped
 * when it is already done, so running it again continues a release that stopped.
 *
 *   npm run release                            release, after asking
 *   node scripts/release.ts notes <version>    print a version's changelog entry, from this checkout
 */

const ROOT = join(import.meta.dirname, "..");
const VERSION_FILE = "packages/core/src/index.ts";
/**
 * The temporary worktree a release works in. Always the same folder, so that each run clears what an
 * interrupted one left. Only one release can run at a time.
 */
const WORKTREE = join(tmpdir(), "sortpile-release");
const HEALTH_PATH = "/api/health";
/** How often, and how many times, the deployed app is asked for its version. */
const LIVE_INTERVAL_MS = 5_000;
const LIVE_ATTEMPTS = 24;
/** How long one such request may take: a stopped machine first has to start. */
const LIVE_TIMEOUT_MS = 20_000;

/** Runs a program and returns what it prints. */
function read(program: string, ...args: string[]): string {
  return execFileSync(program, args, { cwd: ROOT, encoding: "utf8" }).trim();
}

/** Like `read`, but undefined when the program fails, without showing why. */
function tryRead(program: string, ...args: string[]): string | undefined {
  try {
    return execFileSync(program, args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

const git = (...args: string[]) => read("git", ...args);
const lines = (text: string) => text.split("\n").filter((line) => line !== "");

/** The commit on main that set `version`: its pull request's merge. */
function commitThatSet(version: string): string {
  const commit = git(
    "log",
    "--first-parent",
    "-1",
    "--format=%H",
    `-S${versionLine(version)}`,
    "origin/main",
    "--",
    VERSION_FILE,
  );
  if (commit === "") {
    throw new Error(`Found no commit on origin/main that set ${version}.`);
  }
  return commit;
}

/** The merges that main got while the release's pull request was open, which its changelog may miss. */
function mergedMeanwhile(commit: string): string[] {
  const [main, branch] = git("show", "-s", "--format=%P", commit).split(" ");
  if (main === undefined || branch === undefined) return [];
  return lines(
    git(
      "log",
      "--first-parent",
      "--merges",
      "--format=%s: %b",
      `${branch}..${main}`,
    ),
  );
}

/** The commit `tag` names on GitHub, or undefined when it isn't there. */
function taggedCommit(tag: string): string | undefined {
  // An annotated tag's commit is on the line ending in ^{}.
  const refs = lines(
    git("ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`),
  );
  return refs.at(-1)?.split("\t")[0];
}

/** The version the deployed app answers with, or undefined when it doesn't answer with one. */
async function liveVersion(origin: string): Promise<string | undefined> {
  try {
    const response = await fetch(`${origin}${HEALTH_PATH}`, {
      signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
    });
    const { version } = (await response.json()) as { version?: string };
    return version;
  } catch {
    return undefined;
  }
}

async function waitUntilLive(origin: string, version: string): Promise<void> {
  for (let attempt = 0; attempt < LIVE_ATTEMPTS; attempt++) {
    if ((await liveVersion(origin)) === version) return;
    await sleep(LIVE_INTERVAL_MS);
  }
  throw new Error(
    `${origin} doesn't answer with version ${version}. See "fly logs", then run this again.`,
  );
}

async function confirm(question: string): Promise<boolean> {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  // Without an answer (the input ended), nothing is released.
  const ended = new Promise<string>((resolve) =>
    prompt.once("close", () => resolve("")),
  );
  const answer = await Promise.race([
    prompt.question(`${question} [y/N] `),
    ended,
  ]);
  prompt.close();
  return /^y(es)?$/i.test(answer.trim());
}

/** Deletes the temporary worktree, from the disk and from git's list, if it is there. */
function clearWorktree(): void {
  rmSync(WORKTREE, { recursive: true, force: true, maxRetries: 5 });
  git("worktree", "prune");
}

/** Runs `work` in a temporary worktree at `commit`, so that this checkout is left alone. */
async function inWorktree(
  commit: string,
  work: (folder: string) => Promise<void>,
): Promise<void> {
  clearWorktree();
  try {
    git("worktree", "add", "--quiet", "--detach", WORKTREE, commit);
    await work(WORKTREE);
  } finally {
    try {
      clearWorktree();
    } catch (error) {
      // The release itself is unaffected, and so is an error on its way out.
      console.warn(
        `Couldn't delete ${WORKTREE}. The next release tries again.`,
        error,
      );
    }
  }
}

async function release(): Promise<void> {
  git("fetch", "--quiet", "--tags", "origin", "main");
  const version = versionIn(git("show", `origin/main:${VERSION_FILE}`));
  const tag = tagOf(version);
  if (tryRead("gh", "auth", "status") === undefined) {
    throw new Error("Sign in to GitHub first: gh auth login");
  }
  const releases = JSON.parse(
    read("gh", "release", "list", "--limit", "1000", "--json", "tagName"),
  ) as { tagName: string }[];
  if (releases.some((published) => published.tagName === tag)) {
    throw new Error(
      `${version} is already released. Merge the next version's changelog first: run /release in Claude Code.`,
    );
  }
  const previous = newestRelease(
    lines(git("tag", "--list")).filter((name) => name !== tag),
  );
  if (previous === undefined) {
    throw new Error("No earlier release is tagged, so main can't be the next.");
  }
  if (compareVersions(version, previous) <= 0) {
    throw new Error(`${version} isn't newer than ${previous}.`);
  }
  if (tryRead("fly", "auth", "whoami") === undefined) {
    throw new Error("Sign in to fly.io first: fly auth login");
  }

  const commit = commitThatSet(version);
  const entry = parseChangelog(git("show", `${commit}:CHANGELOG.md`)).find(
    (candidate) => candidate.version === version,
  );
  if (entry === undefined) {
    throw new Error(`CHANGELOG.md has no entry for ${version}.`);
  }
  const origin = /^\s*SORTPILE_ORIGIN = "(.+)"$/m.exec(
    git("show", `${commit}:fly.toml`),
  )?.[1];
  if (origin === undefined) {
    throw new Error("fly.toml sets no SORTPILE_ORIGIN.");
  }
  const tagged = taggedCommit(tag);
  if (tagged !== undefined && tagged !== commit) {
    throw new Error(`${tag} is already on GitHub, on another commit.`);
  }
  const live = (await liveVersion(origin)) === version;

  console.log(`\nsortpile ${version}, after ${previous}\n\n${entry.notes}\n`);
  console.log(`Commit: ${git("log", "-1", "--format=%h %s", commit)}`);
  const missed = mergedMeanwhile(commit);
  if (missed.length > 0) {
    console.log(
      "\nMerged while the changelog was in review, so it may not mention:",
    );
    for (const merge of missed) console.log(`  ${merge}`);
  }
  const todo = [
    ...(tagged === undefined
      ? ["build the web app", "run the checks", `push the tag ${tag}`]
      : []),
    ...(live ? [] : [`deploy to ${origin}`]),
    "publish the GitHub release",
  ];
  if (!(await confirm(`\nThis will ${todo.join(", ")}. Go on?`))) {
    console.log("Nothing was released.");
    return;
  }

  if (tagged === undefined || !live) {
    await inWorktree(commit, async (folder) => {
      if (tagged === undefined) {
        // Through a shell: npm is a .cmd on Windows, which only a shell runs.
        execSync("npm ci --no-audit --no-fund", {
          cwd: folder,
          stdio: "inherit",
        });
        // Built first, so that a version that can't be built is never tagged, and because one of
        // 0.1.0's tests needs a built web app.
        execSync("npm run build", { cwd: folder, stdio: "inherit" });
        execSync("npm run check", { cwd: folder, stdio: "inherit" });
        // Forced: a run whose push failed left the tag here, and only here.
        git("tag", "--force", "-a", tag, "-m", `sortpile ${version}`, commit);
        git("push", "--quiet", "origin", `refs/tags/${tag}`);
      }
      if (!live) {
        // One machine, which the single volume needs (README "Deploy").
        execFileSync("fly", ["deploy", "--ha=false"], {
          cwd: folder,
          stdio: "inherit",
        });
        await waitUntilLive(origin, version);
      }
    });
  }
  const url = execFileSync(
    "gh",
    [
      "release",
      "create",
      tag,
      "--verify-tag",
      "--title",
      `sortpile ${version}`,
      "--notes-file",
      "-",
    ],
    { cwd: ROOT, encoding: "utf8", input: entry.notes },
  ).trim();
  console.log(`\nReleased sortpile ${version}: ${url}`);
}

function notes(version: string): void {
  const entry = parseChangelog(
    readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"),
  ).find((candidate) => candidate.version === version);
  if (entry === undefined) {
    throw new Error(`CHANGELOG.md has no entry for ${version}.`);
  }
  console.log(entry.notes);
}

const [command, argument] = process.argv.slice(2);
try {
  if (command === undefined) await release();
  else if (command === "notes" && argument !== undefined) notes(argument);
  else throw new Error("Usage: npm run release [-- notes <version>]");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
