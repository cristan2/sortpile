import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INDEX,
  claim,
  close,
  finish,
  openSteps,
  outcomeOf,
  planProblems,
  slugOf,
  type PlanFiles,
} from "./build-plan.ts";
import { readPlan } from "./plan-files.ts";

const lines = (...text: string[]) => text.join("\r\n");
const HEADER = [
  "| ID | Step | Track | Owner | Depends on | Status |",
  "|---|---|---|---|---|---|",
];
const DAY = "2026-12-28";

const step = (id: string, outcome?: string) =>
  lines(
    `# ${id} · Title`,
    "",
    ...(outcome === undefined ? [] : [outcome]),
    "- **Goal:** something.",
    "",
  );

const PLAN: PlanFiles = {
  [INDEX]: lines(
    "# Backlog",
    "",
    "| Area | Letter | What goes in it |",
    "|---|---|---|",
    "| [Books](areas/books.md) | Q | Maps |",
    "| [Web](areas/web.md) | W | Pages |",
    "",
  ),
  "areas/books.md": lines(
    "# Books",
    "",
    ...HEADER,
    "| Q1 | [Improvement - Book map: generation](../build-log/Q1.md) | Pipeline | Agent | P1 | In progress (step/Q1-book-map-generation) |",
    "| Q2 | [Book map: contract](../build-log/Q2.md) | Shared | Agent | Q1 | Blocked |",
    "| Q4 | [Fix - A stray estimate](../build-log/Q4.md) | Pipeline | Agent, Human review | — | Ready |",
    "",
    "## Ideas",
    "",
    "- An idea.",
    "",
  ),
  "areas/web.md": lines(
    "# Web",
    "",
    ...HEADER,
    "| W1 | [Book page](../build-log/W1.md) | Web | Human | Q1, Q2 | Blocked |",
    "",
  ),
  "build-log/P1.md": step("P1", "**Done:** 2026-12-01"),
  "build-log/P2.md": step("P2", "**Closed:** 2026-12-02. Not needed."),
  "build-log/Q1.md": step("Q1"),
  "build-log/Q2.md": step("Q2"),
  "build-log/Q4.md": step("Q4"),
  "build-log/W1.md": step("W1"),
};

const statusOf = (files: PlanFiles, id: string) =>
  openSteps(files).find((candidate) => candidate.id === id)?.status;
const changedIn = (files: PlanFiles) =>
  Object.keys(files).filter((file) => files[file] !== PLAN[file]);

describe("openSteps", () => {
  it("reads every row of the linked area files", () => {
    const steps = openSteps(PLAN);
    expect(steps.map((candidate) => candidate.id)).toEqual([
      "Q1",
      "Q2",
      "Q4",
      "W1",
    ]);
    expect(steps[2]).toMatchObject({
      title: "Fix - A stray estimate",
      owner: "Agent, Human review",
      dependsOn: [],
      file: "areas/books.md",
    });
    expect(steps[3]?.dependsOn).toEqual(["Q1", "Q2"]);
  });
});

describe("outcomeOf", () => {
  it("reads how a step ended from its file", () => {
    expect(outcomeOf(PLAN, "P1")).toBe("Done");
    expect(outcomeOf(PLAN, "P2")).toBe("Closed");
    expect(outcomeOf(PLAN, "Q1")).toBeUndefined();
  });
});

describe("slugOf", () => {
  it("takes the first words of the title without its kind prefix", () => {
    expect(slugOf("Improvement - Book map: generation")).toBe(
      "book-map-generation",
    );
    expect(slugOf("Fix - A pace or token ratio measured on a few words")).toBe(
      "a-pace-or-token",
    );
  });
});

describe("claim", () => {
  it("sets a Ready step In progress with its branch, changing only its area file", () => {
    const { files } = claim(PLAN, "q4", "step/Q4-a-stray-estimate");
    expect(files["areas/books.md"]).toContain(
      "| Q4 | [Fix - A stray estimate](../build-log/Q4.md) | Pipeline | Agent, Human review | — | In progress (step/Q4-a-stray-estimate) |\r\n",
    );
    expect(changedIn(files)).toEqual(["areas/books.md"]);
  });

  it("refuses a step that isn't Ready or isn't open", () => {
    expect(() => claim(PLAN, "Q2", "step/Q2-x")).toThrow(/Blocked/);
    expect(() => claim(PLAN, "P1", "step/P1-x")).toThrow(/No open step P1/);
  });
});

describe("finish", () => {
  it("removes the row and writes the date in the step's file", () => {
    const { files } = finish(PLAN, "Q4", DAY);
    expect(files["areas/books.md"]).not.toContain("Q4");
    expect(files["areas/books.md"]).toContain("| Blocked |\r\n\r\n## Ideas");
    expect(files["build-log/Q4.md"]).toBe(
      lines(
        "# Q4 · Title",
        "",
        `**Done:** ${DAY}`,
        "",
        "- **Goal:** something.",
        "",
      ),
    );
    expect(changedIn(files)).toEqual(["areas/books.md", "build-log/Q4.md"]);
  });

  it("flips only the steps whose prerequisites are now all Done, in any area", () => {
    const first = finish(PLAN, "Q1", DAY);
    expect(first.nowReady).toEqual(["Q2"]);
    expect(statusOf(first.files, "Q2")).toBe("Ready");
    expect(statusOf(first.files, "W1")).toBe("Blocked");
    expect(finish(first.files, "Q2", DAY).nowReady).toEqual(["W1"]);
  });

  it("refuses a step that is Blocked or already Done", () => {
    expect(() => finish(PLAN, "Q2", DAY)).toThrow(/not In progress/);
    expect(() => finish(PLAN, "P1", DAY)).toThrow(/No open step P1/);
  });
});

describe("close", () => {
  it("removes the row, writes the reason, and names the steps left waiting", () => {
    const { files, waiting } = close(PLAN, "Q2", DAY, "Not needed any more.");
    expect(outcomeOf(files, "Q2")).toBe("Closed");
    expect(files["build-log/Q2.md"]).toContain(
      `**Closed:** ${DAY}. Not needed any more.\r\n`,
    );
    expect(statusOf(files, "Q2")).toBeUndefined();
    expect(waiting).toEqual(["W1"]);
    expect(finish(files, "Q1", DAY).nowReady).toEqual([]);
  });

  it("needs a reason", () => {
    expect(() => close(PLAN, "Q2", DAY, " ")).toThrow(/reason/);
  });
});

describe("planProblems", () => {
  it("finds nothing wrong in a consistent plan", () => {
    expect(planProblems(PLAN)).toEqual([]);
  });

  it("names a finished step with a row, a step nothing lists, and a Closed prerequisite", () => {
    const closed = close(PLAN, "Q2", DAY, "Not needed.").files;
    expect(
      planProblems({
        ...closed,
        "build-log/Q4.md": step("Q4", `**Done:** ${DAY}`),
        "build-log/Z1.md": step("Z1"),
      }),
    ).toEqual([
      "Q4 is Done but still has a row in areas/books.md.",
      "W1 depends on Q2, which is Closed.",
      "Z1 is neither open in an area nor Done or Closed.",
    ]);
  });

  it("finds nothing wrong in the repository's own backlog", () => {
    const plan = readPlan(join(import.meta.dirname, "..", "docs"));
    expect(openSteps(plan).length).toBeGreaterThan(0);
    expect(planProblems(plan)).toEqual([]);
  });
});
