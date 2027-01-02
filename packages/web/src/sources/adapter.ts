import type {
  Id,
  ItemType,
  Source,
  SourceKind,
  SourceRow,
  State,
} from "@sortpile/core";
import type { FileRefresh, SourceRefresh } from "../state/session.ts";

/** A kind-specific field of the Add Source dialog (§4.1), stored under `key` in the Source's `config`. */
export interface SourceField {
  readonly key: string;
  readonly label: string;
  readonly multiline?: boolean;
  readonly placeholder?: string;
  /**
   * The values to pick from, for a field that isn't typed. When adding, several can be ticked, and each becomes
   * its own Source (§4.1), as a file's parts do; the settings of a Source pick one. At most one field of a kind
   * has them.
   */
  readonly options?: readonly SourceFieldOption[];
}

/** `refreshes` of the kinds that `fetch` refreshes in full. */
export const REFRESHES_BY_FETCH =
  "Refreshes from its Pile's menu, or by itself if you turn that on below.";

export interface SourceFieldOption {
  readonly value: string;
  readonly label: string;
}

/**
 * Fetches one kind of Source. Adapters live in `web`, not `core`, because some read files in the
 * browser and others call the server.
 *
 * `fetch` rejects with an `Error` whose message the Pile header shows as is (§4.7): it says what went
 * wrong and what to do.
 */
/** The operation a fetch of a Source applies (§4.3): a full refresh, or a top-up. */
export type FetchOperation = "refreshSource" | "topUpSource";

export interface SourceAdapter {
  readonly kind: SourceKind;
  /** The kind as the Add Source dialog names it. */
  readonly label: string;
  /** What its Pile gets, as a sentence under the kind in the dialog. Keep it true to `sourceSupport.ts` (§7.11). */
  readonly about: string;
  /** How its Pile refreshes (§4.4), as a sentence that follows `about`. */
  readonly refreshes: string;
  readonly fields: readonly SourceField[];
  /**
   * The one Type of the Items its Sources deliver (§5.5): the dialog then doesn't ask for a Type. Unset for a kind that
   * can bring anything, whose Type starts as `mixed`.
   */
  readonly itemType?: ItemType;
  /**
   * The default of the "use shared metadata" import option (§5.5.3): on for the Letterboxd kinds,
   * Goodreads and IMDb, whose pages are never fetched, off (unset) for the others.
   */
  readonly sharedMetadata?: boolean;
  /**
   * Set for a Source read from a file the user uploads (§4.4): it refreshes only when a new file is
   * uploaded, so "Refresh all" and automatic refresh skip it, and `fetch` only rejects.
   */
  readonly upload?: boolean;
  /**
   * How a file the user uploads is read, for every kind that a file can add or refresh: those with
   * `upload`, and the Letterboxd diary, which its RSS feed also tops up.
   */
  readonly file?: SourceFileReader;
  /** What the settings of a Source say about where it comes from, e.g. its Letterboxd member. */
  describe?(config: Source["config"]): SourceDescription;
  /**
   * Set when `fetch` gives only the Source's latest entries (the Letterboxd diary's RSS feed, §6): a
   * fetch then tops the Pile up (§4.3), adding what it lacks and removing nothing.
   */
  readonly topUp?: boolean;
  /** The name the dialog suggests for a Source with this config. */
  defaultName(config: Source["config"]): string;
  /**
   * Turns the fields as typed into the config to store, and the name to suggest, before a Source is
   * added or its fields change: e.g. a Steam profile URL into its steamID64, so that two spellings of
   * one profile store the same config. Rejects as `fetch` does. Without it the fields are stored as typed.
   */
  resolve?(config: Source["config"]): Promise<ResolvedConfig>;
  fetch(config: Source["config"]): Promise<SourceRow[]>;
}

/** A labelled fact about a Source, for its settings: "Letterboxd member: ana". */
export interface SourceDescription {
  readonly label: string;
  readonly value: string;
}

/** The files a kind of Source is read from (§4.4), in the browser: they never reach the server (ADR 0002). */
export interface SourceFileReader {
  /** The name of the file input: "Export ZIP". */
  readonly label: string;
  /** The file input's `accept`. */
  readonly accept: string;
  /** How to get the file, shown under the input when the dialog adds from one. */
  readonly hint?: string;
  /** The Pile menu's entry that asks for a newer file. */
  readonly refreshLabel: string;
  /** Reads a file. Rejects with a message to show as is, as `SourceAdapter.fetch` does, when it can't be used. */
  read(file: File): Promise<SourceFile>;
}

/** A file once read: the rows of one Source, or an export that holds several. */
export type SourceFile = SingleSourceFile | MultiSourceFile;

/** A file that is one Source: it refreshes the Pile it is uploaded to, and no other. */
export interface SingleSourceFile {
  readonly holds: "one";
  /** The name the dialog suggests. */
  name(state: State): string;
  /** What the file turned out to be, as a sentence the dialog shows, for a kind that reads several kinds of file. */
  readonly detected?: string;
  readonly config: Source["config"];
  readonly rows: readonly SourceRow[];
  /**
   * Why the file can't refresh a Source with this config, as a message to show as is, or undefined when it can.
   * Missing for a kind any of whose files can refresh any of its Sources.
   */
  refusal?(config: Source["config"]): string | undefined;
}

/** An export whose parts each become a Source of their own, and which refreshes them together. */
export interface MultiSourceFile {
  readonly holds: "several";
  /** The kind the Add Source dialog offers these files under; a part may be of another kind. */
  readonly offeredAs: SourceKind;
  /** The heading of the dialog's tick boxes: "Add from ana's export". */
  readonly title: string;
  /** What a part is called in messages: "file" and "files". */
  readonly partName: { readonly one: string; readonly many: string };
  /**
   * The parts it offers to add: those that aren't Sources yet and, when the file doesn't say whose it is, also
   * those that are, marked `added`, as they may be another person's.
   */
  parts(state: State): readonly SourceFilePart[];
  /**
   * What uploading the file to the Pile of `sourceId` does or, when the file doesn't say whose it is (a
   * Goodreads export), the Piles the person chooses from (§4.8).
   */
  refresh(state: State, sourceId: Id): UploadRefresh | RefreshChoices;
}

/** The parts of a file that aren't Sources yet. */
export function newParts(
  file: MultiSourceFile,
  state: State,
): SourceFilePart[] {
  return file.parts(state).filter((part) => part.added !== true);
}

/** A part of a file that can become a Source, as the Add Source dialog offers it. */
export interface SourceFilePart {
  /** Identifies the part among its file's. */
  readonly id: string;
  /** What its tick box says. */
  readonly label: string;
  readonly kind: SourceKind;
  readonly name: string;
  readonly config: Source["config"];
  /** Set when a Source holds this part already: adding it makes a second Pile of it. */
  readonly added?: true;
  rows(): readonly SourceRow[];
}

/** What an uploaded file does, and whether it is one for the Source it was uploaded to. */
export interface UploadRefresh extends FileRefresh {
  readonly accepted: boolean;
}

/** The Piles an uploaded file could refresh: the person chooses which it does, and the others stay as they are. */
export interface RefreshChoices {
  readonly choices: readonly RefreshChoice[];
}

/** A Pile that an uploaded file could refresh. */
export interface RefreshChoice extends SourceRefresh {
  /**
   * Set when the file has nothing for this Source, so that `rows` is empty: what that may mean, in words that
   * follow the Pile's name. It is refreshed, which empties its Pile, only when the person asks for it.
   */
  readonly missing?: string;
  /**
   * Set when the file has this Source's part, but another Pile holds the same part and the file wasn't uploaded
   * to this one: that, in words that follow what would change. One export fits only one of the Piles, so it
   * starts unticked.
   */
  readonly shared?: string;
}

/** What `SourceAdapter.resolve` gives. */
export interface ResolvedConfig {
  readonly config: Source["config"];
  readonly name: string;
}

/**
 * What `SourceAdapter.fetch` rejects with when the Source gave only part of what it holds (the GOG
 * wishlist's first page, when its later pages failed, §6): the rows it did give, and the message the Pile
 * header shows. They top the Pile up (§4.3) rather than refresh it, so the Items the missing part holds
 * stay.
 */
export class PartialFetchError extends Error {
  readonly rows: SourceRow[];
  constructor(message: string, rows: SourceRow[]) {
    super(message);
    this.name = "PartialFetchError";
    this.rows = rows;
  }
}
