import type { Collection } from "../model/state.ts";
import type { Id, Settings } from "../model/types.ts";
import type { ApplyResult } from "../ops/apply.ts";
import type { Changes } from "./storage.ts";

export const collections: readonly Collection[] = [
  "boards",
  "lists",
  "cards",
  "items",
  "sources",
];

/**
 * What to write after `apply`: the records and Settings fields it touched, which its inverse names, with
 * their values in the new state. Undo and redo are `apply` too, so their results work the same way.
 */
export function changesOf({
  state,
  inverse,
}: Pick<ApplyResult, "state" | "inverse">): Changes {
  const changes: Record<string, Record<string, unknown>> = {};
  for (const collection of collections) {
    const touched = inverse.patch[collection];
    if (touched === undefined) continue;
    const records: Readonly<Record<Id, unknown>> = state[collection];
    changes[collection] = Object.fromEntries(
      Object.keys(touched).map((id) => [
        id,
        Object.hasOwn(records, id) ? records[id] : null,
      ]),
    );
  }
  const { settings } = inverse.patch;
  if (settings !== undefined) {
    changes["settings"] = Object.fromEntries(
      (Object.keys(settings) as (keyof Settings)[]).map((key) => [
        key,
        state.settings[key],
      ]),
    );
  }
  return changes as Changes;
}
