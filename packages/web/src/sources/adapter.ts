import type { ItemType, Source, SourceKind, SourceRow } from "@sortpile/core";

/** A kind-specific field of the Add Source dialog (§4.1), stored under `key` in the Source's `config`. */
export interface SourceField {
  readonly key: string;
  readonly label: string;
  readonly multiline?: boolean;
  readonly placeholder?: string;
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
  readonly fields: readonly SourceField[];
  /** The Type of the Items its Sources deliver (§5.5); `mixed` when unset. The default of the Type import option. */
  readonly itemType?: ItemType;
  /**
   * The default of the "use shared metadata" import option (§5.5.3): on for the Letterboxd kinds, off
   * (unset) for the others until IGDB comes in milestone G.
   */
  readonly sharedMetadata?: boolean;
  /**
   * Set for a Source read from a file the user uploads (§4.4): it refreshes only when a new file is
   * uploaded, so "Refresh all" and automatic refresh skip it, and `fetch` only rejects.
   */
  readonly upload?: boolean;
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
