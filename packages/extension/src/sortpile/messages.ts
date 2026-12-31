// What the background script asks of the bridge in a sortpile tab.
import type { EntryPointQuestion } from "@sortpile/core";

/** A question to pass on to the app, and how long its answer is worth waiting for. */
export interface BridgeRequest {
  readonly question: EntryPointQuestion;
  readonly timeoutMs: number;
}
