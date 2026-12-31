// What the extension's other parts tell the background script.
import type { PageDestination } from "@sortpile/core";

export type ExtensionRequest =
  /** From the menu, which may close: the background script goes on. */
  | {
      readonly kind: "save";
      readonly tabId: number;
      /** Missing: My pile alone. */
      readonly destination?: PageDestination;
    }
  /** From the bridge: sortpile is open in its tab, and takes pages. */
  | { readonly kind: "sortpile-open" };

export function tellBackground(request: ExtensionRequest): Promise<unknown> {
  return chrome.runtime.sendMessage(request);
}
