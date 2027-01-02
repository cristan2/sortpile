import type { Changes, VersionStep } from "@sortpile/core";

/** Records that one tab has stored, for the other tabs of the browser to take in (§11.1). */
export interface TabChanges extends VersionStep {
  /** The shape of the records: a tab running another version of the app may not know it. */
  readonly schemaVersion: number;
  readonly changes: Changes;
}

/** What one tab tells the others: what it changed, or `null` when it has replaced all data. */
export type TabMessage = TabChanges | null;
