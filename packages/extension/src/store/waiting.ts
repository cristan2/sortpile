// The pages that aren't in sortpile yet (SPEC §19.4.2). Each has a key of its own in the browser's storage, so that
// two saves at once can't lose one another's.
import type { HandedPage, Id } from "@sortpile/core";

export interface WaitingPage {
  readonly page: HandedPage;
  /** When the user saved it. */
  readonly since: number;
  /** sortpile can't take this page, now or later: it stays for the user to see, and isn't handed over again. */
  readonly refused?: true;
}

const KEY_PREFIX = "waiting:";
const keyOf = (id: Id) => `${KEY_PREFIX}${id}`;

/** All of them, oldest first. */
export async function readWaiting(): Promise<WaitingPage[]> {
  const stored = await chrome.storage.local.get<Record<string, unknown>>(null);
  return Object.entries(stored)
    .filter(([key]) => key.startsWith(KEY_PREFIX))
    .map(([, value]) => value as WaitingPage)
    .sort((a, b) => a.since - b.since);
}

export function writeWaiting(waiting: WaitingPage): Promise<void> {
  return chrome.storage.local.set({ [keyOf(waiting.page.id)]: waiting });
}

export function removeWaiting(ids: readonly Id[]): Promise<void> {
  return chrome.storage.local.remove(ids.map(keyOf));
}

/** Whether a change of the browser's storage is about them. */
export function isAboutWaiting(changedKeys: readonly string[]): boolean {
  return changedKeys.some((key) => key.startsWith(KEY_PREFIX));
}
