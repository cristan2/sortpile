/**
 * The rules of a release (SPEC §12.9): how `CHANGELOG.md` is read and how versions compare.
 * `release.ts` runs the commands around them.
 */

export type ChangelogEntry = { version: string; date: string; notes: string };

const VERSION = String.raw`\d+\.\d+\.\d+`;
/** An entry's heading: `## 0.0.2 (2026-12-23)`. */
const HEADING = new RegExp(
  String.raw`^## (${VERSION}) \((\d{4}-\d{2}-\d{2})\)$`,
);

/** The changelog's entries, in the file's order: newest first. */
export function parseChangelog(text: string): ChangelogEntry[] {
  const entries: { version: string; date: string; lines: string[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, version, date] = HEADING.exec(line) ?? [];
    if (version !== undefined && date !== undefined) {
      entries.push({ version, date, lines: [] });
    } else if (line.startsWith("## ")) {
      throw new Error(
        `CHANGELOG.md: "${line}" isn't a heading like "## 0.0.2 (2026-12-23)".`,
      );
    } else {
      entries.at(-1)?.lines.push(line);
    }
  }
  return entries.map(({ version, date, lines }) => ({
    version,
    date,
    notes: lines.join("\n").trim(),
  }));
}

/** Below 0 when `a` is the older version, above 0 when it is the newer one. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export const tagOf = (version: string): string => `v${version}`;

/** The newest version among git tags, ignoring tags that aren't a release's. */
export function newestRelease(tags: readonly string[]): string | undefined {
  const release = new RegExp(`^v${VERSION}$`);
  return tags
    .filter((tag) => release.test(tag))
    .map((tag) => tag.slice(1))
    .sort(compareVersions)
    .at(-1);
}

/** The line of `packages/core/src/index.ts` that sets the version. */
export const versionLine = (version: string): string =>
  `export const version = "${version}";`;

/** The version that file sets. */
export function versionIn(source: string): string {
  const found = new RegExp(
    `^export const version = "(${VERSION})";$`,
    "m",
  ).exec(source)?.[1];
  if (found === undefined) {
    throw new Error("packages/core/src/index.ts sets no version.");
  }
  return found;
}
