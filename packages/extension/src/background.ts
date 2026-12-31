// The extension's background script: a click on its icon saves the page the user is on (SPEC §19.1). The browser
// stops it when it is idle and starts it again for an event, so it keeps nothing in memory that matters.
import { showMark, type Mark } from "./mark.ts";
import { readTab } from "./page/readTab.ts";
import { askSortpile } from "./sortpile/tabs.ts";

chrome.action.onClicked.addListener((tab) => {
  void save(tab)
    .catch((error: unknown): Mark => {
      console.error("The page could not be saved.", error);
      return "failed";
    })
    .then(showMark);
});

/** Hands the page in `tab` to sortpile, and resolves once sortpile has stored it. */
async function save(tab: chrome.tabs.Tab): Promise<Mark> {
  const page = await readTab(tab);
  if (page === undefined) return "failed";
  const answer = await askSortpile({ kind: "addPages", pages: [page] });
  return answer?.pages[0]?.stored === true ? "saved" : "failed";
}
