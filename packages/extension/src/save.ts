// Saves the page in a tab to sortpile, and says on the icon what became of it (SPEC §19.1, §19.4).
import type { HandedPage, PageDestination, PageResult } from "@sortpile/core";
import { showMark, type Mark } from "./mark.ts";
import { readTab } from "./page/readTab.ts";
import { keepBoardsCopy } from "./sortpile/boardsCopy.ts";
import { askSortpile } from "./sortpile/tabs.ts";

/** What the menu asks of the background script, which goes on when the menu closes. */
export interface SaveRequest {
  readonly kind: "save";
  readonly tabId: number;
  /** Missing: My pile alone. */
  readonly destination?: PageDestination;
}

export async function save(
  tab: chrome.tabs.Tab,
  destination: PageDestination | undefined,
): Promise<void> {
  let mark: Mark = "failed";
  try {
    const page = await readTab(tab);
    if (page !== undefined)
      mark = await handOver({
        ...page,
        ...(destination !== undefined && { destination }),
      });
  } catch (error) {
    console.error("The page could not be saved.", error);
  }
  await showMark(mark);
}

async function handOver(page: HandedPage): Promise<Mark> {
  const answer = await askSortpile({ kind: "addPages", pages: [page] });
  const result = answer?.pages[0];
  if (wasRefused(result)) {
    // The icon can't say that the List is gone or its Board locked. Handed over again as one that waited, the
    // page isn't added twice, and sortpile says itself what became of it (§18.8). The menu then needs new names.
    await askSortpile({ kind: "addPages", pages: [page], waited: true });
    await keepBoardsCopy();
  }
  return markOf(result);
}

/** Whether the page went to My pile because its destination couldn't take it (§18.7). */
const wasRefused = (result: PageResult | undefined) =>
  result?.stored === true &&
  result.outcome.kind === "my-pile" &&
  result.outcome.refused !== undefined;

/** The mark for sortpile's answer, or for none (§19.4.4). */
export function markOf(result: PageResult | undefined): Mark {
  if (result?.stored !== true) return "failed";
  const { outcome } = result;
  switch (outcome.kind) {
    case "list":
    case "new-list":
    case "repeated": // This very page was stored by a handover whose answer was lost.
      return "saved";
    case "already-placed":
      return "already-there";
    case "my-pile":
      return outcome.item.change === "added" ? "saved" : "already-there";
  }
}
