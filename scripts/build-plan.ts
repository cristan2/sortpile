/**
 * Reads and updates the build plan's status tables, following the rules in `docs/BUILD_PLAN.md`:
 * the steps' tables in the milestone files (`docs/milestones/*.md`) and the milestones' contents
 * table in `BUILD_PLAN.md`. Pure text in, text out, so that `step.ts` stays a thin layer over git
 * and the file system, and these rules can be tested on fixture tables.
 */

/** The build plan's files by their path relative to `docs/`: `BUILD_PLAN.md` and its milestone files. */
export type PlanFiles = Readonly<Record<string, string>>;

export const INDEX = "BUILD_PLAN.md";

export interface Step {
  readonly id: string;
  readonly title: string;
  /** The name of the step's milestone file without its folder and `.md`: `acceptance-test`. */
  readonly group: string;
  readonly owner: string;
  /** Step IDs and `group <milestone file name>` entries; empty for "—". */
  readonly dependsOn: readonly string[];
  readonly status: string;
  /** The milestone file the row is in. */
  readonly file: string;
  /** The row's index in that file's lines. */
  readonly line: number;
}

export type MilestoneStatus =
  "done" | "ready" | "blocked" | "partly refined" | "unrefined";

/** The line a milestone file's intro carries while it still holds an outline of steps to plan. */
export const PARTLY_REFINED = "**Partly refined.**";

interface Milestone {
  /** The row's first cell, the milestone's linked name. */
  readonly name: string;
  readonly file: string;
  readonly status: string;
  readonly progress: string;
  readonly line: number;
}

const STEP_TABLE = /^\|\s*ID\s*\|\s*Step\s*\|/;
const MILESTONE_TABLE = /^\|\s*Milestone\s*\|\s*Status\s*\|/;

function cellsOf(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** The visible text of a title cell: `[Title](../build-log/ID.md)` gives `Title`. */
function titleText(cell: string): string {
  return cell.replace(/^\[(.*)\]\([^)]*\)$/, "$1");
}

/** The data rows of every table whose header matches, with their line index. */
function rowsOf(
  text: string,
  header: RegExp,
): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = [];
  let inTable = false;
  text.split(/\r?\n/).forEach((line, index) => {
    if (header.test(line)) inTable = true;
    else if (!line.startsWith("|")) inTable = false;
    else if (inTable && !/^\|\s*-/.test(line))
      rows.push({ cells: cellsOf(line), line: index });
  });
  return rows;
}

/** `milestones/acceptance-test.md` gives `acceptance-test`, the name "Depends on" uses for the whole milestone. */
function groupOf(file: string): string {
  return file.replace(/^.*\//, "").replace(/\.md$/, "");
}

function stepsOf(file: string, text: string): Step[] {
  const group = groupOf(file);
  const steps: Step[] = [];
  for (const { cells, line } of rowsOf(text, STEP_TABLE)) {
    const [id, title, , owner, dependsOn, status] = cells;
    // A row marked "Moved to …" is left out: the step lives on in its new table.
    if (
      id === undefined ||
      status === undefined ||
      status.startsWith("Moved to")
    )
      continue;
    steps.push({
      id,
      title: titleText(title ?? ""),
      group,
      owner: owner ?? "",
      dependsOn: (dependsOn ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "" && entry !== "—" && entry !== "-"),
      status,
      file,
      line,
    });
  }
  return steps;
}

/** The milestone files the contents table of `BUILD_PLAN.md` links to, relative to `docs/`. */
export function milestoneFiles(index: string): string[] {
  return milestonesOf(index).map((milestone) => milestone.file);
}

function milestonesOf(index: string): Milestone[] {
  return rowsOf(index, MILESTONE_TABLE).flatMap(({ cells, line }) => {
    const name = cells[0] ?? "";
    const file = /\]\(([^)]+)\)/.exec(name)?.[1];
    return file === undefined
      ? []
      : [
          {
            name,
            file,
            status: cells[1] ?? "",
            progress: cells[2] ?? "",
            line,
          },
        ];
  });
}

/** Every step row of the milestone files, in the order of the contents table. */
export function parseSteps(files: PlanFiles): Step[] {
  return milestoneFiles(files[INDEX] ?? "").flatMap((file) =>
    stepsOf(file, files[file] ?? ""),
  );
}

function findStep(steps: readonly Step[], id: string): Step {
  const wanted = id.toLowerCase();
  const step = steps.find((candidate) => candidate.id.toLowerCase() === wanted);
  if (step === undefined) throw new Error(`No step ${id} in the build plan.`);
  return step;
}

/** Whether one "Depends on" entry is met: a step that is Done, or a group whose every step is Done. */
function isMet(entry: string, steps: readonly Step[]): boolean {
  const group = /^group\s+(\S+)$/i.exec(entry)?.[1];
  if (group !== undefined) {
    const members = steps.filter(
      (step) => step.group.toLowerCase() === group.toLowerCase(),
    );
    if (members.length === 0)
      throw new Error(`"Depends on" names group ${group}, which has no steps.`);
    return members.every((step) => step.status === "Done");
  }
  return findStep(steps, entry).status === "Done";
}

export function isReady(step: Step, steps: readonly Step[]): boolean {
  return step.dependsOn.every((entry) => isMet(entry, steps));
}

/**
 * A milestone's status from its steps, as the contents table defines it. `partlyRefined` says its
 * file still holds an outline of steps to plan, so that its steps all being Done doesn't make it done.
 */
export function milestoneStatus(
  steps: readonly Step[],
  partlyRefined = false,
): MilestoneStatus {
  if (steps.length === 0) return "unrefined";
  if (steps.every((step) => step.status === "Done"))
    return partlyRefined ? "partly refined" : "done";
  if (
    steps.some(
      (step) =>
        step.status === "Ready" || step.status.startsWith("In progress"),
    )
  )
    return "ready";
  return "blocked";
}

/**
 * A milestone's progress cell: its Done steps out of all its steps, `3/4`, with a `*` while
 * `partlyRefined` says an outline of steps is still to plan (`4/4*`). `—` when it has no steps yet.
 */
export function milestoneProgress(
  steps: readonly Step[],
  partlyRefined = false,
): string {
  if (steps.length === 0) return "—";
  const done = steps.filter((step) => step.status === "Done").length;
  return `${done}/${steps.length}${partlyRefined ? "*" : ""}`;
}

/** The text with the last cell of the row at `line` set to `value`, keeping its line endings. */
function withLastCell(text: string, line: number, value: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const row = lines[line] ?? "";
  const cut = row.trimEnd().replace(/\|$/, "").lastIndexOf("|");
  lines[line] = `${row.slice(0, cut)}| ${value} |`;
  return lines.join(eol);
}

function withStatus(files: PlanFiles, step: Step, status: string): PlanFiles {
  return {
    ...files,
    [step.file]: withLastCell(files[step.file] ?? "", step.line, status),
  };
}

/** The text with the row at `line` replaced by `cells`, keeping its line endings. */
function withRow(text: string, line: number, cells: readonly string[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  lines[line] = `| ${cells.join(" | ")} |`;
  return lines.join(eol);
}

/** The contents table with every milestone's status and progress recomputed from its steps. */
function withMilestoneStatuses(files: PlanFiles): PlanFiles {
  let index = files[INDEX] ?? "";
  for (const milestone of milestonesOf(index)) {
    const text = files[milestone.file] ?? "";
    const steps = stepsOf(milestone.file, text);
    const partlyRefined = text.includes(PARTLY_REFINED);
    const status = milestoneStatus(steps, partlyRefined);
    const progress = milestoneProgress(steps, partlyRefined);
    if (status !== milestone.status || progress !== milestone.progress)
      index = withRow(index, milestone.line, [
        milestone.name,
        status,
        progress,
      ]);
  }
  return { ...files, [INDEX]: index };
}

/**
 * A branch slug from a step's title: its first words, lower-case, without the "Improvement -" or
 * "Fix -" prefix. "Book map: generation" gives `book-map-generation`.
 */
export function slugOf(title: string, maxWords = 4): string {
  return title
    .replace(/^(Improvement|Fix)\s+-\s+/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .slice(0, maxWords)
    .join("-");
}

/** Sets a Ready step to `In progress (<branch>)`. Throws when the step isn't Ready. */
export function claim(
  files: PlanFiles,
  id: string,
  branch: string,
): { files: PlanFiles; step: Step } {
  const step = findStep(parseSteps(files), id);
  if (step.status !== "Ready")
    throw new Error(`${step.id} is "${step.status}", not Ready.`);
  return { files: withStatus(files, step, `In progress (${branch})`), step };
}

/**
 * Sets a step to Done, flips to Ready every Blocked step whose "Depends on" is now all Done, and
 * updates the milestones' statuses. Throws when the step isn't In progress or Ready.
 */
export function finish(
  files: PlanFiles,
  id: string,
): { files: PlanFiles; step: Step; nowReady: string[] } {
  const step = findStep(parseSteps(files), id);
  if (step.status !== "Ready" && !step.status.startsWith("In progress")) {
    throw new Error(`${step.id} is "${step.status}", not In progress.`);
  }
  let updated = withStatus(files, step, "Done");
  const steps = parseSteps(updated);
  const nowReady = steps.filter(
    (other) => other.status === "Blocked" && isReady(other, steps),
  );
  for (const other of nowReady) updated = withStatus(updated, other, "Ready");
  return {
    files: withMilestoneStatuses(updated),
    step,
    nowReady: nowReady.map((other) => other.id),
  };
}
