import { reasonOf } from "../errors.ts";
import type { SyncStatus } from "./runner.ts";

/** What the main menu says of Sync (§17.6). */

/** "today at 14:32", or with the date on another day, in the browser's own format. */
export function timeText(at: number, now: number): string {
  const [then, today] = [new Date(at), new Date(now)];
  const time = then.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return then.toDateString() === today.toDateString()
    ? `today at ${time}`
    : `${then.toLocaleDateString()} at ${time}`;
}

/** Where Sync stands, and when this browser last synced, as one or two sentences. */
export function statusText(
  status: SyncStatus,
  syncedAt: number | undefined,
  now: number,
): string {
  const last =
    syncedAt === undefined ? "" : `Last synced ${timeText(syncedAt, now)}.`;
  const say = (text: string) => (last === "" ? text : `${text} ${last}`);
  switch (status.kind) {
    case "idle":
      return last === "" ? "Not synced yet." : last;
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
