import { execSync } from "node:child_process";
import { existsSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";

/**
 * `node scripts/install.ts`, run before `check`, `e2e`, `dev` and the rest (package.json's `pre`
 * scripts) and after `npm run step -- claim`: runs `npm install` when this checkout's dependencies are
 * missing or older than its `package-lock.json`.
 *
 * Without it, a worktree under `.claude/worktrees/` that was never installed silently resolves its
 * packages, `@sortpile/core` included, from the main checkout's `node_modules` further up, and
 * typechecks or tests that checkout's code instead of its own.
 */

const ROOT = join(import.meta.dirname, "..");
const LOCK = join(ROOT, "package-lock.json");
/** What npm writes into `node_modules` on every install: the record of what's installed. */
const INSTALLED = join(ROOT, "node_modules", ".package-lock.json");

/** Why an install is needed, or undefined when the dependencies are current. */
function staleness(): string | undefined {
  if (!existsSync(INSTALLED)) return "this checkout has no node_modules";
  if (statSync(LOCK).mtimeMs > statSync(INSTALLED).mtimeMs) {
    return "package-lock.json changed since the last install";
  }
  return undefined;
}

export function ensureInstalled(): void {
  const reason = staleness();
  if (reason === undefined) return;
  console.log(`Running npm install: ${reason}.`);
  execSync("npm install --no-audit --no-fund", { cwd: ROOT, stdio: "inherit" });
  // npm leaves the record alone when there was nothing to change, which would ask again next time.
  const now = new Date();
  utimesSync(INSTALLED, now, now);
}

if (import.meta.main) ensureInstalled();
