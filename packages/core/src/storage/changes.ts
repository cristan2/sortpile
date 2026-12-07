import {
  collections,
  type Collection,
  type CollectionMaps,
  type RecordOf,
} from "../model/state.ts";
import type { Id, Settings } from "../model/types.ts";
import type { ApplyResult } from "../ops/apply.ts";
import type { RestorePatch } from "../ops/operation.ts";
import type { Changes } from "./storage.ts";

type Records<C extends Collection = Collection> = {
  [K in C]?: Readonly<Record<Id, RecordOf<K> | null>>;
};

/**
 * What to write after `apply`: the records and Settings fields it touched, which its inverse names, with
 * their values in the new state. Undo and redo are `apply` too, so their results work the same way.
 */
export function changesOf({
  state,
  inverse,
}: Pick<ApplyResult, "state" | "inverse">): Changes {
  const records: Records = {};
  for (const collection of collections)
    addTouched(records, collection, state, inverse.patch);
  const touched = inverse.patch.settings;
  if (touched === undefined) return records;
  const settings: { -readonly [K in keyof Settings]?: Settings[K] } = {};
  const copy = <K extends keyof Settings>(key: K) => {
    settings[key] = state.settings[key];
  };
  // The cast is needed: `Object.keys` is typed as `string[]`.
  (Object.keys(touched) as (keyof Settings)[]).forEach(copy);
  return { ...records, settings };
}

function addTouched<C extends Collection>(
  records: Records<C>,
  collection: C,
  state: CollectionMaps<C>,
  patch: RestorePatch,
): void {
  const touched = patch[collection];
  if (touched === undefined) return;
  const current = state[collection];
  records[collection] = Object.fromEntries(
    Object.keys(touched).map((id) => [
      id,
      Object.hasOwn(current, id) ? current[id]! : null,
    ]),
  );
}
