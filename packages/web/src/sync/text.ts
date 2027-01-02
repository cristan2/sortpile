import { reasonOf } from "../errors.ts";
import type { SyncStatus } from "./runner.ts";

/** What the main menu says of Sync (§17.6). */

const isSameDay = (one: number, other: number) =>
  new Date(one).toDateString() === new Date(other).toDateString();

/** "at 14:32" in the browser's own format, after the date on another day. */
function dateAndTime(at: number, now: number): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return isSameDay(at, now)
    ? `at ${time}`
    : `${then.toLocaleDateString()} at ${time}`;
}

/** "today at 14:32", or with the date on another day. */
export function timeText(at: number, now: number): string {
  const text = dateAndTime(at, now);
  return isSameDay(at, now) ? `today ${text}` : text;
}

/** A sync the user asked for with "Sync now", while the menu that shows its answer is open. */
export type AskedSync = "none" | "running" | "over";

/** Where Sync stands, and when this browser last synced, as one or two sentences. */
export function statusText(
  status: SyncStatus,
  syncedAt: number | undefined,
  now: number,
  asked: AskedSync = "none",
): string {
  if (asked === "running") return "Syncing…";
  const last =
    syncedAt === undefined ? "" : `Last synced ${dateAndTime(syncedAt, now)}.`;
  const say = (text: string) => (last === "" ? text : `${text} ${last}`);
  switch (status.kind) {
    case "idle":
      if (last === "") return "Not synced yet.";
      // The time alone may be the one shown before, and then nothing would seem to have happened.
      return asked === "over" ? `Up to date. ${last}` : last;
    case "waiting":
      return say("Changes are waiting to sync.");
    case "conflict":
      return say("Paused until you choose which copy to keep.");
    case "newer-schema":
      return say(
        "Paused: a newer version of sortpile made the synced copy. Reload the page.",
      );
    case "failed":
      return say(`The last sync failed${reasonOf(status.error)}.`);
  }
}
