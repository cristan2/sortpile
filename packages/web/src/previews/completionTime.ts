import {
  fetchedCompletionTimes,
  formatCompletionTime,
  isCompletionTime,
  SECONDS_PER_HOUR,
  shownCompletionTime,
  type CompletionTimes,
  type Item,
} from "@sortpile/core";

/** How completion times (§5.8) read in tooltips and in the Item editor. */

/** The most decimals of an hour the Item editor's field shows. */
const HOUR_DECIMALS = 2;

/**
 * IGDB's times in words, such as "Time to complete, from 37 submissions to IGDB: 4½ h hastily, 10 h
 * normally, 27 h completely", or undefined when it has none.
 */
export function completionTimesText(
  times: CompletionTimes,
): string | undefined {
  const { count } = times;
  const parts = (["hastily", "normally", "completely"] as const).flatMap(
    (pace) => {
      const seconds = times[pace];
      return seconds === undefined
        ? []
        : [`${formatCompletionTime(seconds)} ${pace}`];
    },
  );
  if (parts.length === 0) return undefined;
  const from =
    count === undefined
      ? "from IGDB"
      : `from ${count} ${count === 1 ? "submission" : "submissions"} to IGDB`;
  return `Time to complete, ${from}: ${parts.join(", ")}`;
}

/** Where the completion time an Item shows comes from: "Your time", or IGDB's times. Undefined for none. */
export function completionTimeNote(item: Item): string | undefined {
  const shown = shownCompletionTime(item);
  if (shown === undefined) return undefined;
  if (shown.manual) return "Your time";
  return completionTimesText(fetchedCompletionTimes(item) ?? {});
}

/** A completion time as the Item editor's field holds it, in hours: `8.5`. Empty for none. */
export function hoursText(seconds: number | undefined): string {
  return seconds === undefined
    ? ""
    : String(Number((seconds / SECONDS_PER_HOUR).toFixed(HOUR_DECIMALS)));
}

/** Hours typed by hand, `8.5` or `8,5`, in whole seconds, or undefined when they aren't a time above zero. */
export function parseHours(text: string): number | undefined {
  const typed = text.trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(typed)) return undefined;
  const seconds = Math.round(
    Number(typed.replace(",", ".")) * SECONDS_PER_HOUR,
  );
  return isCompletionTime(seconds) ? seconds : undefined;
}

/** HowLongToBeat's search for a title: a page for the user to open, which the server never asks (ADR 0004). */
export function howLongToBeatUrl(title: string): string {
  return `https://howlongtobeat.com/?q=${encodeURIComponent(title)}`;
}
