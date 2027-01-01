// What the extension keeps in the browser: its settings, and a copy of sortpile's names (SPEC §19.3, §19.4.3).
import type { EntryPointAnswers, Id } from "@sortpile/core";

/** Where a page goes when the user picks nothing else (§19.3.1). */
export interface Defaults {
  /** A Board's id, or `MY_PILE_ID` for no Board, just the Pile. Missing: ask. */
  readonly boardId?: Id;
  /** The default List of each Board that has one, by the Board's id. */
  readonly listIds: Readonly<Record<Id, Id>>;
}

/** The Boards with their Lists, the Own piles with the defaults among them, and the User tags, as they were when sortpile was last open. */
export type BoardsCopy = EntryPointAnswers["boards"];

/** The save panel's fields that show only when the user wants them (§19.5.2). */
export const OPTIONAL_FIELDS = ["note", "userTags", "type", "price"] as const;
export type OptionalField = (typeof OPTIONAL_FIELDS)[number];

export interface Stored {
  readonly defaults: Defaults;
  /** "Show the Card before saving" (§19.1.1). */
  readonly showCard: boolean;
  /** Those the save panel shows. */
  readonly shownFields: readonly OptionalField[];
  /** Missing until sortpile was open once. */
  readonly boardsCopy?: BoardsCopy;
}

/** The settings until the user changes them (default): the save panel, with nothing but what every page needs. */
const INITIAL: Stored = {
  defaults: { listIds: {} },
  showCard: true,
  shownFields: [],
};

export async function readStored(): Promise<Stored> {
  const stored: Partial<Stored> = await chrome.storage.local.get([
    "defaults",
    "showCard",
    "shownFields",
    "boardsCopy",
  ]);
  return { ...INITIAL, ...stored };
}

export function writeStored(change: Partial<Stored>): Promise<void> {
  return chrome.storage.local.set(change);
}
