import type { Id, State, Timestamp } from "@sortpile/core";

/** How old a Source with automatic refresh may be before the app refreshes it on opening (default), §4.4. */
export const AUTO_REFRESH_AGE_MS = 24 * 60 * 60 * 1000;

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
