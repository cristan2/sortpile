// How the Inspector words an inspection (SPEC §16.3.4).
import type { Inspection, RecordedRequest } from "@sortpile/core";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatDuration(ms: number): string {
  return ms < SECOND_MS
    ? `${Math.round(ms)} ms`
    : `${(ms / SECOND_MS).toFixed(1)} s`;
}

/** An age in its largest whole unit, such as `3 h`. */
export function formatAge(ms: number): string {
  if (ms >= DAY_MS) return `${Math.floor(ms / DAY_MS)} d`;
  if (ms >= HOUR_MS) return `${Math.floor(ms / HOUR_MS)} h`;
  if (ms >= MINUTE_MS) return `${Math.floor(ms / MINUTE_MS)} min`;
  return `${Math.floor(ms / SECOND_MS)} s`;
}

/** The parts of the one-line summary (§16.2.3): provider or kinds, status, challenge, time, cache. */
export function summaryParts(inspection: Inspection): string[] {
  const { summary, result } = inspection;
  const who =
    summary.provider ??
    (result.target === "source"
      ? result.kinds.map((k) => k.kind).join(", ") || "no Source kind"
      : "no provider");
  const { challenged, marks } = summary.challenge;
  // A link nothing fetches, such as a Letterboxd list's, asked no one.
  const unanswered =
    inspection.requests.length === 0 ? "no requests" : "no answer";
  return [
    who,
    summary.status === undefined ? unanswered : `HTTP ${summary.status}`,
    challenged
      ? `challenged: ${marks.map((m) => `${m.rule} (${m.detail})`).join(", ")}`
      : "not challenged",
    formatDuration(summary.timeMs),
    ...(summary.cachedAgeMs !== undefined
      ? [`cached ${formatAge(summary.cachedAgeMs)} ago`]
      : result.target === "item"
        ? ["not cached"]
        : []),
  ];
}

/** A request on one line. An answer that broke off midway has both a status and an error. */
export function requestLine(request: RecordedRequest): string {
  return [
    `${request.method} ${request.status ?? "no answer"}`,
    ...(request.error === undefined ? [] : [request.error]),
    formatDuration(request.timeMs),
  ].join(" · ");
}

/** A block of JSON laid out to be read; text that doesn't parse, a cut block too, stays as it is. */
export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** A field's value as text: a string as it is, anything else as JSON. */
export function valueText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

/** A `<meta>` tag's name, whichever attribute gives it, and the rest of its attributes. */
export function metaRow(
  tag: Readonly<Record<string, string>>,
): [name: string, value: string] {
  const named = ["property", "name", "itemprop", "http-equiv"].find(
    (attribute) => tag[attribute] !== undefined,
  );
  const rest = Object.entries(tag).filter(([attribute]) => attribute !== named);
  const value =
    rest.length === 1 && rest[0]![0] === "content"
      ? rest[0]![1]
      : rest.map(([attribute, v]) => `${attribute}="${v}"`).join(" ");
  return [named === undefined ? "" : tag[named]!, value];
}
