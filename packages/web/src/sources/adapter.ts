import type { Source, SourceKind, SourceRow } from "@sortpile/core";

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
export interface SourceAdapter {
  readonly kind: SourceKind;
  /** The kind as the Add Source dialog names it. */
  readonly label: string;
  readonly fields: readonly SourceField[];
  /** The name the dialog suggests for a Source with this config. */
  defaultName(config: Source["config"]): string;
  fetch(config: Source["config"]): Promise<SourceRow[]>;
}
