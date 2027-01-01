// What the extension's other parts tell the background script.
import type { HandedPage, PageDestination } from "@sortpile/core";

export type ExtensionRequest =
  /** From the menu, which may close: the background script goes on. */
  | {
      readonly kind: "save";
      readonly tabId: number;
      /** Missing: its Pile alone. */
      readonly destination?: PageDestination;
    }
  /** From the save panel, which has read the page itself. */
  | {
      readonly kind: "save-page";
      readonly page: HandedPage;
      /** Whether a Card that places it on that Board already goes to the page's destination (§19.5.4). */
      readonly move: boolean;
    }
  /** From the bridge: sortpile is open in its tab, and takes pages. */
  | { readonly kind: "sortpile-open" };

export function tellBackground(request: ExtensionRequest): Promise<unknown> {
  return chrome.runtime.sendMessage(request);
}
