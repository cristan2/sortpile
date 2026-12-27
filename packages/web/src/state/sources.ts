import {
  identityKey,
  type Id,
  type State,
  type Timestamp,
} from "@sortpile/core";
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

/** How many Items a refresh would add to a Source's Pile and take out of it (§4.3). */
export interface RefreshChange {
  readonly added: number;
  readonly removed: number;
}

/**
 * What refreshing a Source with these rows would change, compared as the refresh itself does, by identity: of
 * two Items with one identity (a Target URL edited to another's), the refresh keeps the first.
 */
export function refreshChange(
  state: State,
  { sourceId, rows }: SourceRefresh,
): RefreshChange {
  const source = state.sources[sourceId];
  if (source === undefined) return { added: 0, removed: 0 };
  const held = new Set(
    source.itemIds.map((id) => identityKey(source.kind, state.items[id]!)),
  );
  const delivered = new Set(rows.map((row) => identityKey(source.kind, row)));
  const kept = [...held].filter((key) => delivered.has(key)).length;
  return {
    added: delivered.size - kept,
    removed: source.itemIds.length - kept,
  };
}
