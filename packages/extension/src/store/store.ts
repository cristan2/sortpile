// What the extension keeps in the browser: its settings, and a copy of sortpile's names (SPEC §19.3, §19.4.3).
import type { EntryPointAnswers, Id, PageDestination } from "@sortpile/core";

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
  /**
   * Where the last page was saved, and the last List on each Board (§19.3.5). Only selected beforehand where the
   * defaults leave something open, so it never saves a page without a question.
   */
  readonly lastPicked: Defaults;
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
  lastPicked: { listIds: {} },
  showCard: true,
  shownFields: [],
};

export async function readStored(): Promise<Stored> {
  const stored: Partial<Stored> = await chrome.storage.local.get([
    "defaults",
    "lastPicked",
    "showCard",
    "shownFields",
    "boardsCopy",
  ]);
  return { ...INITIAL, ...stored };
}

export function writeStored(change: Partial<Stored>): Promise<void> {
  return chrome.storage.local.set(change);
}

/** Remembers where a page is saved, for the next one (§19.3.5): a Board, or `MY_PILE_ID` for its Pile alone. */
export async function rememberPick(
  boardId: Id,
  destination: PageDestination | undefined,
): Promise<void> {
  try {
    const { lastPicked } = await readStored();
    await writeStored({
      lastPicked: withPick(lastPicked, boardId, destination),
    });
  } catch (error) {
    // Only a convenience: it never holds back a save.
    console.error("The last pick could not be kept.", error);
  }
}

/** The last picks with this one. A new List has no id yet, so none is selected on its Board next time. */
export function withPick(
  { listIds }: Defaults,
  boardId: Id,
  destination: PageDestination | undefined,
): Defaults {
  if (destination === undefined) return { boardId, listIds };
  const next = { ...listIds };
  if ("listId" in destination) next[boardId] = destination.listId;
  else delete next[boardId];
  return { boardId, listIds: next };
}
