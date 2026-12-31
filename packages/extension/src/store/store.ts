// What the extension keeps in the browser: its settings, and a copy of sortpile's names (SPEC §19.3, §19.4.3).
import type { EntryPointAnswers, Id } from "@sortpile/core";

/** Where a page goes when the user picks nothing else (§19.3.1). */
export interface Defaults {
  /** A Board's id, or My pile's. Missing: ask. */
  readonly boardId?: Id;
  /** The default List of each Board that has one, by the Board's id. */
  readonly listIds: Readonly<Record<Id, Id>>;
}

/** The Boards with their Lists, and the User tags, as they were when sortpile was last open. */
export type BoardsCopy = EntryPointAnswers["boards"];

export interface Stored {
  readonly defaults: Defaults;
  /** Missing until sortpile was open once. */
  readonly boardsCopy?: BoardsCopy;
}

const NO_DEFAULTS: Defaults = { listIds: {} };

export async function readStored(): Promise<Stored> {
  const stored: Partial<Stored> = await chrome.storage.local.get([
    "defaults",
    "boardsCopy",
  ]);
  return { ...stored, defaults: stored.defaults ?? NO_DEFAULTS };
}

export function writeStored(change: Partial<Stored>): Promise<void> {
  return chrome.storage.local.set(change);
}
