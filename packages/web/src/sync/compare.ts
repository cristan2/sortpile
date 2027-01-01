import { equalData, type Item, type Source, type State } from "@sortpile/core";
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

/** Whether two States hold the same data (§17.5.3), but for fetched data and the device-only settings. */
export function sameData(a: State, b: State): boolean {
  return (
    equalData(a.boards, b.boards) &&
    equalData(a.lists, b.lists) &&
    equalData(a.cards, b.cards) &&
    equalRecords(a.items, b.items, FETCHED_ITEM_FIELDS) &&
    equalRecords(a.sources, b.sources, FETCHED_SOURCE_FIELDS) &&
    equalData(a.piles, b.piles) &&
    equalData(sharedSettings(a.settings), sharedSettings(b.settings))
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
    ids.every((id) => Object.hasOwn(b, id) && equalData(a[id], b[id], ignored))
  );
}
