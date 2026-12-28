/**
 * Reads and updates the backlog, following the rules in `docs/WORKFLOW.md`: the open steps' tables
 * in the area files (`docs/areas/*.md`), and the line in a step's own file (`docs/build-log/<ID>.md`)
 * that says it is Done or Closed. Pure text in, text out, so that `step.ts` stays a thin layer over
 * git and the file system, and these rules can be tested on fixture files.
 */

/** The plan's files by their path relative to `docs/`: `BACKLOG.md`, its area files and the step files. */
export type PlanFiles = Readonly<Record<string, string>>;

export const INDEX = "BACKLOG.md";
export const STEP_FOLDER = "build-log";

/** An open step: a row in an area file's table. */
export interface Step {
  readonly id: string;
  readonly title: string;
  readonly owner: string;
  /** Step IDs; empty for "—". */
  readonly dependsOn: readonly string[];
  readonly status: string;
  /** The area file the row is in. */
  readonly file: string;
  /** The row's index in that file's lines. */
  readonly line: number;
}

/** How a step that left its area's table ended. */
export type Outcome = "Done" | "Closed";

const STEP_TABLE = /^\|\s*ID\s*\|\s*Step\s*\|/;
const AREA_TABLE = /^\|\s*Area\s*\|/;
/** `**Done:** 2026-12-28`, or `**Closed:** 2026-12-28. The reason.` */
const OUTCOME = /^\*\*(Done|Closed):\*\* /m;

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

function stepsOf(file: string, text: string): Step[] {
  return rowsOf(text, STEP_TABLE).flatMap(({ cells, line }) => {
    const [id, title, , owner, dependsOn, status] = cells;
    if (id === undefined || status === undefined) return [];
    return [
      {
        id,
        title: titleText(title ?? ""),
        owner: owner ?? "",
        dependsOn: (dependsOn ?? "")
          .split(",")
          .map((entry) => entry.trim())
          .filter((entry) => entry !== "" && entry !== "—" && entry !== "-"),
        status,
        file,
        line,
      },
    ];
  });
}

/** The area files the table of `BACKLOG.md` links to, relative to `docs/`. */
export function areaFiles(index: string): string[] {
  return rowsOf(index, AREA_TABLE).flatMap(({ cells }) => {
    const file = /\]\(([^)]+)\)/.exec(cells[0] ?? "")?.[1];
    return file === undefined ? [] : [file];
  });
}

/** Every open step, in the order of the areas and of their tables. */
export function openSteps(files: PlanFiles): Step[] {
  return areaFiles(files[INDEX] ?? "").flatMap((file) =>
    stepsOf(file, files[file] ?? ""),
  );
}

function stepFile(id: string): string {
  return `${STEP_FOLDER}/${id}.md`;
}

/** How a step ended, as its file says, or `undefined` while it hasn't. */
export function outcomeOf(files: PlanFiles, id: string): Outcome | undefined {
  return OUTCOME.exec(files[stepFile(id)] ?? "")?.[1] as Outcome | undefined;
}

function findStep(files: PlanFiles, id: string): Step {
  const wanted = id.toLowerCase();
  const step = openSteps(files).find(
    (candidate) => candidate.id.toLowerCase() === wanted,
  );
  if (step === undefined) throw new Error(`No open step ${id} in the backlog.`);
  return step;
}

/** Whether every step in "Depends on" is Done. A Closed one never is: the step must be planned again. */
export function isReady(files: PlanFiles, step: Step): boolean {
  return step.dependsOn.every((id) => outcomeOf(files, id) === "Done");
}

/** `text` with its line at `line` replaced by `replacement`, or removed, keeping its line endings. */
function withLine(text: string, line: number, replacement?: string): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  lines.splice(line, 1, ...(replacement === undefined ? [] : [replacement]));
  return lines.join(eol);
}

function withStatus(files: PlanFiles, step: Step, status: string): PlanFiles {
  const text = files[step.file] ?? "";
  const row = text.split(/\r?\n/)[step.line] ?? "";
  const cut = row.trimEnd().replace(/\|$/, "").lastIndexOf("|");
  return {
    ...files,
    [step.file]: withLine(text, step.line, `${row.slice(0, cut)}| ${status} |`),
  };
}

/** Takes the step out of its area's table, and writes how it ended under its file's title. */
function withOutcome(files: PlanFiles, step: Step, outcome: string): PlanFiles {
  const file = stepFile(step.id);
  const text = files[file];
  if (text === undefined) throw new Error(`${step.id} has no file ${file}.`);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const [title = "", ...rest] = text.split(/\r?\n/);
  return {
    ...files,
    [step.file]: withLine(files[step.file] ?? "", step.line),
    [file]: [title, "", outcome, ...rest].join(eol),
  };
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
  const step = findStep(files, id);
  if (step.status !== "Ready")
    throw new Error(`${step.id} is "${step.status}", not Ready.`);
  return { files: withStatus(files, step, `In progress (${branch})`), step };
}

/**
 * Marks a step Done on `date` in its own file, removes its row, and flips to Ready every Blocked
 * step whose "Depends on" is now all Done. Throws when the step isn't In progress or Ready.
 */
export function finish(
  files: PlanFiles,
  id: string,
  date: string,
): { files: PlanFiles; step: Step; nowReady: string[] } {
  const step = findStep(files, id);
  if (step.status !== "Ready" && !step.status.startsWith("In progress")) {
    throw new Error(`${step.id} is "${step.status}", not In progress.`);
  }
  let updated = withOutcome(files, step, `**Done:** ${date}`);
  const nowReady = openSteps(updated).filter(
    (other) => other.status === "Blocked" && isReady(updated, other),
  );
  for (const other of nowReady) updated = withStatus(updated, other, "Ready");
  return { files: updated, step, nowReady: nowReady.map((other) => other.id) };
}

/**
 * Drops a step that won't be done: writes `reason` in its own file and removes its row. `waiting`
 * holds the open steps that depend on it, which must be planned again. Works from any status.
 */
export function close(
  files: PlanFiles,
  id: string,
  date: string,
  reason: string,
): { files: PlanFiles; step: Step; waiting: string[] } {
  if (reason.trim() === "") throw new Error("Closing a step needs a reason.");
  const step = findStep(files, id);
  const updated = withOutcome(
    files,
    step,
    `**Closed:** ${date}. ${reason.trim()}`,
  );
  return {
    files: updated,
    step,
    waiting: openSteps(updated)
      .filter((other) => other.dependsOn.includes(step.id))
      .map((other) => other.id),
  };
}

/** What is inconsistent between the areas' tables and the step files, one sentence each. */
export function planProblems(files: PlanFiles): string[] {
  const problems: string[] = [];
  const open = openSteps(files);
  const ids = open.map((step) => step.id);
  for (const step of open) {
    const { id } = step;
    if (ids.indexOf(id) !== ids.lastIndexOf(id))
      problems.push(`${id} has more than one row.`);
    if (files[stepFile(id)] === undefined)
      problems.push(`${id} has a row but no file ${stepFile(id)}.`);
    const outcome = outcomeOf(files, id);
    if (outcome !== undefined)
      problems.push(`${id} is ${outcome} but still has a row in ${step.file}.`);
    for (const needed of step.dependsOn) {
      if (files[stepFile(needed)] === undefined)
        problems.push(`${id} depends on ${needed}, which has no file.`);
      else if (outcomeOf(files, needed) === "Closed")
        problems.push(`${id} depends on ${needed}, which is Closed.`);
    }
    if (step.status === "Blocked" && isReady(files, step))
      problems.push(`${id} is Blocked but its prerequisites are all Done.`);
    if (step.status === "Ready" && !isReady(files, step))
      problems.push(`${id} is Ready but a prerequisite isn't Done.`);
  }
  for (const file of Object.keys(files)) {
    if (!file.startsWith(`${STEP_FOLDER}/`)) continue;
    const id = file.slice(STEP_FOLDER.length + 1).replace(/\.md$/, "");
    if (outcomeOf(files, id) === undefined && !ids.includes(id))
      problems.push(`${id} is neither open in an area nor Done or Closed.`);
  }
  return problems;
}
