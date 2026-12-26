import type { Item, Source, State } from "@sortpile/core";
import { sharedSettings } from "./deviceSettings.ts";

/**
 * What every browser fetches for itself, and when a record was last touched. Neither is a change of the
 * user's (§17.3), so a difference in them alone must not make the user choose.
 */
const FETCHED_ITEM_FIELDS: ReadonlySet<string> = new Set([
  "preview",
  "providerTags",
  "pageType",
  "catalogEntry",
  "catalogQuery",
  "completionTimes",
  "updatedAt",
] satisfies (keyof Item)[]);
const FETCHED_SOURCE_FIELDS: ReadonlySet<string> = new Set([
  "lastError",
  "lastRefreshedAt",
  "updatedAt",
] satisfies (keyof Source)[]);
const NO_FIELDS: ReadonlySet<string> = new Set();

/** Whether two States hold the same data (§17.5.3), but for fetched data and the device-only settings. */
export function sameData(a: State, b: State): boolean {
  return (
    equal(a.boards, b.boards) &&
    equal(a.lists, b.lists) &&
    equal(a.cards, b.cards) &&
    equalRecords(a.items, b.items, FETCHED_ITEM_FIELDS) &&
    equalRecords(a.sources, b.sources, FETCHED_SOURCE_FIELDS) &&
    equal(sharedSettings(a.settings), sharedSettings(b.settings))
  );
}

function equalRecords(
  a: Readonly<Record<string, object>>,
  b: Readonly<Record<string, object>>,
  ignored: ReadonlySet<string>,
): boolean {
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => Object.hasOwn(b, id) && equal(a[id], b[id], ignored))
  );
}

/**
 * Deep equality of JSON-like values. The order of an object's keys doesn't matter, and a field that is
 * `undefined` equals a missing one, since a file keeps neither.
 */
function equal(
  a: unknown,
  b: unknown,
  ignored: ReadonlySet<string> = NO_FIELDS,
): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(
    (key) =>
      ignored.has(key) ||
      equal(
        Object.hasOwn(left, key) ? left[key] : undefined,
        Object.hasOwn(right, key) ? right[key] : undefined,
      ),
  );
}
