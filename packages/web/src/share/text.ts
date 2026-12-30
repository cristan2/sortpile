// What the app says of Share links (SPEC §13.5).
import type { ShareLifetime } from "@sortpile/core";
import { countOf } from "../names.ts";

/** The lifetimes the share dialog offers (§13.5.2). */
export const lifetimeLabels: Readonly<Record<ShareLifetime, string>> = {
  1: "1 hour",
  12: "12 hours",
  24: "1 day",
  72: "3 days",
  168: "1 week",
};

export const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/** The time a link has left, in its two largest units: "2 days 3 h left", "11 h 59 min left", "5 min left". */
export function timeLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / MS_PER_MINUTE));
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const days = Math.floor(hours / HOURS_PER_DAY);
  const some = (count: number, text: string) => (count === 0 ? [] : [text]);
  const parts =
    days > 0
      ? [
          countOf(days, "day"),
          ...some(hours % HOURS_PER_DAY, `${hours % HOURS_PER_DAY} h`),
        ]
      : [
          ...some(hours, `${hours} h`),
          ...some(
            minutes % MINUTES_PER_HOUR,
            `${minutes % MINUTES_PER_HOUR} min`,
          ),
        ];
  return `${parts.length === 0 ? "0 min" : parts.join(" ")} left`;
}

/** What the confirmation of a Board's deletion adds, with a space before it, or nothing (§13.5.6). */
export function endingLinksText(count: number): string {
  if (count === 0) return "";
  return count === 1
    ? " Its Share link will stop working."
    : ` Its ${count} Share links will stop working.`;
}

/** Says that the links of Boards that went still work, as the server couldn't be told (§13.5.6). */
export function undeletedText(count: number): string {
  return `${countOf(count, "Share link")} of a deleted Board could not be deleted yet, so ${count === 1 ? "it still works" : "they still work"}. sortpile tries again when it next opens.`;
}
