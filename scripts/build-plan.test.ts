import { describe, expect, it } from "vitest";
import {
  INDEX,
  claim,
  finish,
  isReady,
  milestoneProgress,
  milestoneStatus,
  parseSteps,
  slugOf,
  type PlanFiles,
} from "./build-plan.ts";

const lines = (...text: string[]) => text.join("\r\n");
const HEADER = [
  "| ID | Step | Track | Owner | Depends on | Status |",
  "|---|---|---|---|---|---|",
];

const PLAN: PlanFiles = {
  [INDEX]: lines(
    "# Build plan",
    "",
    "| Status | Meaning |",
    "|---|---|",
    "| **Ready** | Can be picked up. |",
    "",
    "| Milestone | Status | Steps |",
    "|---|---|---|",
    "| [Prototype](milestones/prototype.md) | done | 2/2 |",
    "| [Acceptance test](milestones/acceptance-test.md) | ready | 0/4 |",
    "| [After the prototype](milestones/after-the-prototype.md) | blocked | 0/1 |",
    "| [Web version](milestones/web-version.md) | unrefined | — |",
    "",
  ),
  "milestones/prototype.md": lines(
    "# Prototype",
    "",
    ...HEADER,
    "| P1 | [Contract v1](../build-log/P1.md) | Shared | Agent | — | Done |",
    "| P2 | Draft the prompts | Pipeline | Agent | P1 | Done |",
    "| P9 | [Model trial](../build-log/P9.md) | Pipeline | Human | P2 | Moved to After the prototype |",
    "",
  ),
  "milestones/acceptance-test.md": lines(
    "# Acceptance test",
    "",
    "Intro text.",
    "",
    ...HEADER,
    "| Q1 | [Improvement - Book map: generation](../build-log/Q1.md) | Pipeline | Agent | P2 | In progress (step/Q1-book-map-generation) |",
    "| Q2 | [Book map: contract](../build-log/Q2.md) | Shared | Agent | Q1 | Blocked |",
    "| Q3 | [Book map: trial](../build-log/Q3.md) | Shared | Human | Q1, Q2 | Blocked |",
    "| Q4 | [Fix - A stray estimate](../build-log/Q4.md) | Pipeline | Agent | P1 | Ready |",
    "",
  ),
  "milestones/after-the-prototype.md": lines(
    "# After the prototype",
    "",
    ...HEADER,
    "| P9 | [Model trial](../build-log/P9.md) | Pipeline | Human | P2, group acceptance-test | Blocked |",
    "",
  ),
  "milestones/web-version.md": lines(
    "# Web version",
    "",
    "- An outline, no steps.",
    "",
  ),
};

const statusOf = (files: PlanFiles, id: string) =>
  parseSteps(files).find((step) => step.id === id)?.status;
const milestoneRow = (files: PlanFiles, name: string) =>
  (files[INDEX] ?? "")
    .split("\r\n")
    .find((line) => line.includes(`(milestones/${name}.md)`));

describe("parseSteps", () => {
  it("reads every step row of the linked milestone files, with its group and file", () => {
    const steps = parseSteps(PLAN);
    expect(steps.map((step) => step.id)).toEqual([
      "P1",
      "P2",
      "Q1",
      "Q2",
      "Q3",
      "Q4",
      "P9",
    ]);
    expect(steps[0]).toMatchObject({
      title: "Contract v1",
      group: "prototype",
      file: "milestones/prototype.md",
      dependsOn: [],
      status: "Done",
    });
    expect(steps.find((step) => step.id === "Q3")?.dependsOn).toEqual([
      "Q1",
      "Q2",
    ]);
  });

  it("leaves out a row marked as moved, keeping the step's row in its new group", () => {
    const moved = parseSteps(PLAN).filter((step) => step.id === "P9");
    expect(moved).toEqual([
      expect.objectContaining({
        group: "after-the-prototype",
        status: "Blocked",
      }),
    ]);
  });
});

describe("isReady", () => {
  it("needs a named group's every step to be Done", () => {
    const steps = parseSteps(PLAN);
    const p9 = steps.find((step) => step.id === "P9");
    expect(p9 && isReady(p9, steps)).toBe(false);
  });
});

describe("milestoneStatus", () => {
  it("is unrefined without steps, and otherwise follows the steps' statuses", () => {
    const steps = parseSteps(PLAN);
    const of = (file: string) =>
      milestoneStatus(steps.filter((step) => step.file === file));
    expect(of("milestones/web-version.md")).toBe("unrefined");
    expect(of("milestones/prototype.md")).toBe("done");
    expect(of("milestones/acceptance-test.md")).toBe("ready");
    expect(of("milestones/after-the-prototype.md")).toBe("blocked");
  });

  it("is partly refined when every planned step is Done but an outline is left to plan", () => {
    const steps = parseSteps(PLAN).filter(
      (step) => step.file === "milestones/prototype.md",
    );
    expect(milestoneStatus(steps, true)).toBe("partly refined");
    expect(
      milestoneStatus(
        steps.map((step) => ({ ...step, status: "Ready" })),
        true,
      ),
    ).toBe("ready");
    expect(milestoneStatus([], true)).toBe("unrefined");
  });

  it("keeps a partly refined milestone out of done when a step finishes", () => {
    const files = finish(
      {
        ...PLAN,
        "milestones/acceptance-test.md": (
          PLAN["milestones/acceptance-test.md"] ?? ""
        ).replace("Intro text.", "Intro text. **Partly refined.**"),
      },
      "Q4",
    ).files;
    expect(milestoneRow(files, "prototype")).toContain("| done |");
    let done = finish(files, "Q1").files;
    done = finish(done, "Q2").files;
    done = finish(claim(done, "Q3", "step/Q3-x").files, "Q3").files;
    expect(milestoneRow(done, "acceptance-test")).toContain(
      "| partly refined | 4/4* |",
    );
  });
});

describe("milestoneProgress", () => {
  it("counts the Done steps out of all, leaving out moved rows, and marks an outline still to plan", () => {
    const steps = parseSteps(PLAN);
    const of = (file: string, partlyRefined = false) =>
      milestoneProgress(
        steps.filter((step) => step.file === file),
        partlyRefined,
      );
    expect(of("milestones/prototype.md")).toBe("2/2");
    expect(of("milestones/acceptance-test.md")).toBe("0/4");
    expect(of("milestones/acceptance-test.md", true)).toBe("0/4*");
    expect(of("milestones/web-version.md")).toBe("—");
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
  it("sets a Ready step In progress with its branch, changing only its milestone file", () => {
    const { files } = claim(PLAN, "q4", "step/Q4-a-stray-estimate");
    expect(statusOf(files, "Q4")).toBe(
      "In progress (step/Q4-a-stray-estimate)",
    );
    expect(files["milestones/acceptance-test.md"]).toContain(
      "| Q4 | [Fix - A stray estimate](../build-log/Q4.md) | Pipeline | Agent | P1 | In progress (step/Q4-a-stray-estimate) |\r\n",
    );
    const changed = Object.keys(files).filter(
      (file) => files[file] !== PLAN[file],
    );
    expect(changed).toEqual(["milestones/acceptance-test.md"]);
  });

  it("refuses a step that isn't Ready", () => {
    expect(() => claim(PLAN, "Q2", "step/Q2-x")).toThrow(/Blocked/);
    expect(() => claim(PLAN, "Q9", "step/Q9-x")).toThrow(/No step Q9/);
  });
});

describe("finish", () => {
  it("marks the step Done and flips only the steps whose prerequisites are now all Done", () => {
    const first = finish(PLAN, "Q1");
    expect(statusOf(first.files, "Q1")).toBe("Done");
    expect(first.nowReady).toEqual(["Q2"]);
    expect(statusOf(first.files, "Q3")).toBe("Blocked");
  });

  it("waits for a whole group before unblocking a step in another file, and updates the milestones", () => {
    let files = finish(PLAN, "Q1").files;
    expect(milestoneRow(files, "acceptance-test")).toContain("| ready | 1/4 |");
    files = finish(files, "Q2").files;
    expect(statusOf(files, "Q3")).toBe("Ready");
    files = claim(files, "Q3", "step/Q3-x").files;
    files = finish(files, "Q3").files;
    expect(statusOf(files, "P9")).toBe("Blocked");
    expect(milestoneRow(files, "acceptance-test")).toContain("| ready |");

    const last = finish(files, "Q4");
    expect(last.nowReady).toEqual(["P9"]);
    expect(milestoneRow(last.files, "acceptance-test")).toBe(
      "| [Acceptance test](milestones/acceptance-test.md) | done | 4/4 |",
    );
    expect(milestoneRow(last.files, "after-the-prototype")).toContain(
      "| ready |",
    );
    expect(milestoneRow(last.files, "web-version")).toBe(
      "| [Web version](milestones/web-version.md) | unrefined | — |",
    );
  });

  it("refuses a step that is Blocked or already Done", () => {
    expect(() => finish(PLAN, "Q2")).toThrow(/not In progress/);
    expect(() => finish(PLAN, "P1")).toThrow(/not In progress/);
  });
});
