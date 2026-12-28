import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { INDEX, STEP_FOLDER, areaFiles, type PlanFiles } from "./build-plan.ts";

/** Reads the backlog, its area files and every step's file from the `docs` folder. */
export function readPlan(docs: string): PlanFiles {
  const read = (file: string) => readFileSync(join(docs, file), "utf8");
  const index = read(INDEX);
  const steps = readdirSync(join(docs, STEP_FOLDER))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `${STEP_FOLDER}/${name}`);
  return Object.fromEntries([
    [INDEX, index],
    ...[...areaFiles(index), ...steps].map((file) => [file, read(file)]),
  ]) as PlanFiles;
}
