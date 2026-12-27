import type { Id, State, Timestamp } from "@sortpile/core";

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
