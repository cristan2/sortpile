import type { Timestamp } from "@sortpile/core";

/**
 * A `YYYY-MM-DD` date as the timestamp of its midnight UTC, or undefined, also for a day the month
 * doesn't have (`2026-02-31`), which `Date.UTC` would roll over into the next month.
 */
export function parseDate(value: string | undefined): Timestamp | undefined {
  const text = value?.trim() ?? "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return undefined;
  const time = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString().slice(0, 10) === text ? time : undefined;
}
