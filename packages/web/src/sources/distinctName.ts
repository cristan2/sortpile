import type { State } from "@sortpile/core";

/** `name`, or, when a Source has it already, `name (2)` or the first number that is free. */
export function distinctName(state: State, name: string): string {
  const taken = new Set(
    Object.values(state.sources).map((source) => source.name),
  );
  let distinct = name;
  for (let number = 2; taken.has(distinct); number++)
    distinct = `${name} (${number})`;
  return distinct;
}
