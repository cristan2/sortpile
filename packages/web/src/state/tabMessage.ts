import type { Changes, VersionStep } from "@sortpile/core";

/** Records that one tab has stored, for the other tabs of the browser to take in (§11.6). */
export interface TabChanges extends VersionStep {
  /** The shape of the records: a tab running another version of the app may not know it. */
  readonly schemaVersion: number;
  readonly changes: Changes;
}

/**
 * What one tab tells the others: what it changed, or `null` to look whether the stored data has changed, as
 * after a Restore or a download.
 */
export type TabMessage = TabChanges | null;
