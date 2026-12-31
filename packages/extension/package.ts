import { execFileSync } from "node:child_process";
import { globSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";

/**
 * Makes what Mozilla asks for to sign the extension (README.md), after a normal build: the extension in a zip file,
 * and the source it is built from in another. Chromium browsers load the folder `dist/chromium` as it is.
 */

const ROOT = import.meta.dirname;
const REPO_ROOT = join(ROOT, "../..");
const DIST = join(ROOT, "dist");
/** What a build needs, and nothing else of the repository. */
const SOURCES = [
  "package.json",
  "package-lock.json",
  "tsconfig.base.json",
  "scripts/install.ts",
  "packages/core",
  "packages/extension",
  // npm asks for every workspace of the lockfile.
  "packages/server/package.json",
  "packages/web/package.json",
];
/** Each file's date in the zip file, so that the same build makes the same file. */
const FILE_DATE = new Date(2026, 0, 1);

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" });

// The source must be what was built.
if (git("status", "--porcelain", "--", ...SOURCES) !== "") {
  console.error("Commit the extension's changes first.");
  process.exit(1);
}

execFileSync(process.execPath, [join(ROOT, "build.ts")], { stdio: "inherit" });
const { version } = JSON.parse(
  readFileSync(join(ROOT, "package.json"), "utf8"),
) as { version: string };

const built = join(DIST, "firefox");
const files = globSync("**/*", { cwd: built })
  .filter((file) => statSync(join(built, file)).isFile())
  .sort();
const extensionZip = join(DIST, `sortpile-${version}.zip`);
writeFileSync(
  extensionZip,
  zipSync(
    Object.fromEntries(
      files.map((file) => [
        file.replaceAll("\\", "/"),
        readFileSync(join(built, file)),
      ]),
    ),
    { mtime: FILE_DATE },
  ),
);

const sourceZip = join(DIST, `sortpile-${version}-source.zip`);
git("archive", "--format=zip", `--output=${sourceZip}`, "HEAD", ...SOURCES);

console.log(`To sign:     ${extensionZip}\nIts source:  ${sourceZip}`);
