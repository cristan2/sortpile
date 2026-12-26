// Completion times (SPEC §5.8): which one an Item shows, when IGDB must be asked for them, and how a time
// is written.
import { IGDB_GAME_ID } from "../api/completion-times.ts";
import type { FetchedCompletionTimes, Item, Timestamp } from "./types.ts";

/** How old fetched completion times, or the answer that there are none, may get before IGDB is asked again *(default, §5.8)*: 7 days. */
export const COMPLETION_TIMES_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
/** From this many hours, a time is written in half hours *(default, §5.8)*; below, in minutes. */
export const HALF_HOURS_FROM_HOURS = 1;
/** From this many hours, a time is written in whole hours *(default, §5.8)*. */
export const WHOLE_HOURS_FROM_HOURS = 10;

/** Whether a value is a completion time: a whole number of seconds above zero. */
export function isCompletionTime(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/**
 * The IGDB game whose completion times an Item can have: its catalog entry's, while its Type is game.
 * Undefined for any other Item.
 */
export function completionTimesGameId(
  item: Pick<Item, "catalogEntry" | "type">,
): string | undefined {
  const entry = item.catalogEntry;
  return item.type === "game" &&
    entry?.catalog === "igdb" &&
    IGDB_GAME_ID.test(entry.id)
    ? entry.id
    : undefined;
}

/**
 * The completion times fetched for an Item, or undefined when none were, or they are another game's than
 * its catalog entry. Times without any figure are IGDB's answer that it has none.
 */
export function fetchedCompletionTimes(
  item: Pick<Item, "catalogEntry" | "type" | "completionTimes">,
): FetchedCompletionTimes | undefined {
  const times = item.completionTimes;
  return times !== undefined && times.gameId === completionTimesGameId(item)
    ? times
    : undefined;
}

/**
 * The game to ask IGDB for an Item's completion times with (§5.8), or undefined when there is nothing to
 * ask: it has no IGDB catalog entry, or what was fetched for that entry, "none" included, isn't older
 * than `maxAge`.
 */
export function neededCompletionTimes(
  item: Pick<Item, "catalogEntry" | "type" | "completionTimes">,
  now: Timestamp,
  maxAge: number = COMPLETION_TIMES_MAX_AGE_MS,
): string | undefined {
  const times = fetchedCompletionTimes(item);
  return times !== undefined && now - times.fetchedAt <= maxAge
    ? undefined
    : completionTimesGameId(item);
}

/** The completion time an Item shows, and whether the user typed it. */
export interface ShownCompletionTime {
  readonly seconds: number;
  readonly manual: boolean;
}

/**
 * The completion time an Item shows (§5.8): the Manual completion time, otherwise the fetched `normally`,
 * otherwise none. Never `hastily` or `completely`: the figure on a Card must mean the same on each.
 */
export function shownCompletionTime(
  item: Pick<
    Item,
    "catalogEntry" | "type" | "completionTimes" | "manualCompletionTime"
  >,
): ShownCompletionTime | undefined {
  if (item.manualCompletionTime !== undefined)
    return { seconds: item.manualCompletionTime, manual: true };
  const seconds = fetchedCompletionTimes(item)?.normally;
  return seconds === undefined ? undefined : { seconds, manual: false };
}

/**
 * A completion time as it shows (§5.8): `45 min` under an hour, `8½ h` to the nearest half hour under
 * 10 hours, and `73 h` in whole hours from there.
 */
export function formatCompletionTime(seconds: number): string {
  const hours = seconds / SECONDS_PER_HOUR;
  if (hours < HALF_HOURS_FROM_HOURS) {
    const minutes = Math.max(1, Math.round(seconds / SECONDS_PER_MINUTE));
    // 59 min 40 s rounds up to the hour.
    if (
      minutes <
      HALF_HOURS_FROM_HOURS * (SECONDS_PER_HOUR / SECONDS_PER_MINUTE)
    )
      return `${minutes} min`;
  }
  if (hours >= WHOLE_HOURS_FROM_HOURS) return `${Math.round(hours)} h`;
  const halves = Math.max(2, Math.round(hours * 2));
  return `${Math.floor(halves / 2)}${halves % 2 === 1 ? "½" : ""} h`;
}
