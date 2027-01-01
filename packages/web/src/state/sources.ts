import {
  identityKey,
  type Id,
  type Source,
  type State,
  type Timestamp,
} from "@sortpile/core";
import type { RefreshChoice } from "../sources/adapter.ts";
import type { SourceRefresh } from "./session.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How old a Source with automatic refresh may be before the app refreshes it on opening (default), §4.4. */
export const AUTO_REFRESH_AGE_MS = DAY_MS;

/** A Pile last refreshed more days ago than this shows it in orange (default), §7.2. */
export const OLD_REFRESH_DAYS = 10;

/** And in red when it was more days ago than this (default), §7.2. */
export const VERY_OLD_REFRESH_DAYS = 30;

/** The Sources to refresh when the app opens (§4.4): automatic refresh on, and older than `AUTO_REFRESH_AGE_MS`. */
export function sourcesDueForAutoRefresh(state: State, now: Timestamp): Id[] {
  return Object.values(state.sources)
    .filter(
      (source) =>
        source.autoRefresh &&
        (source.lastRefreshedAt === null ||
          now - source.lastRefreshedAt > AUTO_REFRESH_AGE_MS),
    )
    .map((source) => source.id);
}

/** A last refresh that is getting old: how much so, and its age in words, because colour alone doesn't say it. */
export interface OldRefresh {
  readonly level: "old" | "very-old";
  /** "12 days ago", in whole days. */
  readonly text: string;
}

/** Whether a Pile's last refresh is old enough to stand out (§7.2), or undefined when it isn't. */
export function oldRefresh(
  lastRefreshedAt: Timestamp,
  now: Timestamp,
): OldRefresh | undefined {
  const days = (now - lastRefreshedAt) / DAY_MS;
  if (days <= OLD_REFRESH_DAYS) return undefined;
  return {
    level: days > VERY_OLD_REFRESH_DAYS ? "very-old" : "old",
    text: `${Math.floor(days)} days ago`,
  };
}

/** What a refresh would change in a Source's Pile (§4.3). */
export interface RefreshChange {
  readonly added: number;
  readonly removed: number;
  /** How many of the removed Items have a Card and are in no other Pile, so become Orphans in My pile. */
  readonly orphaned: number;
}

/** How many Items a refresh adds, and the ids of those it removes. */
interface PileChange {
  readonly added: number;
  readonly removed: ReadonlySet<Id>;
}

/**
 * Compared as the refresh itself does, by identity: of two Items with one identity (a Target URL edited to
 * another's), the refresh keeps the first.
 */
function pileChange(
  state: State,
  source: Source,
  rows: SourceRefresh["rows"],
): PileChange {
  const delivered = new Set(rows.map((row) => identityKey(source.kind, row)));
  const removed = new Set<Id>();
  for (const id of source.itemIds)
    if (!delivered.delete(identityKey(source.kind, state.items[id]!)))
      removed.add(id);
  return { added: delivered.size, removed };
}

/**
 * What refreshing Sources with these rows, all in one step, would change in the Pile of each, by Source id. An
 * Item that several of the Piles hold becomes an Orphan only when all of them lose it. A Source that is gone
 * has no entry.
 */
export function refreshChanges(
  state: State,
  refreshes: readonly SourceRefresh[],
): ReadonlyMap<Id, RefreshChange> {
  const changes = new Map<Id, PileChange>();
  for (const { sourceId, rows } of refreshes) {
    const source = state.sources[sourceId];
    if (source !== undefined)
      changes.set(sourceId, pileChange(state, source, rows));
  }
  const withCards = new Set(
    Object.values(state.cards).map((card) => card.itemId),
  );
  const isOrphaned = (id: Id): boolean => {
    const item = state.items[id]!;
    return (
      withCards.has(id) &&
      item.ownPileId === undefined &&
      item.origins.every(
        ({ sourceId }) => changes.get(sourceId)?.removed.has(id) === true,
      )
    );
  };
  return new Map(
    [...changes].map(([sourceId, { added, removed }]) => [
      sourceId,
      {
        added,
        removed: removed.size,
        orphaned: [...removed].filter(isOrphaned).length,
      },
    ]),
  );
}

/** Whether refreshing takes every Item out of a Pile because the file has nothing for its Source (§4.8). */
export function emptiesPile(state: State, choice: RefreshChoice): boolean {
  return (
    choice.missing !== undefined &&
    (state.sources[choice.sourceId]?.itemIds.length ?? 0) > 0
  );
}
