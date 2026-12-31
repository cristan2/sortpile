// The icon's right-click menu (SPEC §19.1.3, §19.4.5).

const SAVE_WITH_OPTIONS = "save-with-options";
const OPEN_SORTPILE = "open-sortpile";

let latest: Promise<unknown> = Promise.resolve();

/** Shows what fits the number of waiting pages. One change at a time, as each takes the old menu away first. */
export function updateIconMenu(waitingCount: number): Promise<unknown> {
  // Also after one that failed.
  latest = latest
    .catch(() => {})
    .then(async () => {
      await chrome.contextMenus.removeAll();
      chrome.contextMenus.create({
        id: SAVE_WITH_OPTIONS,
        contexts: ["action"],
        title: "Save with options…",
      });
      if (waitingCount === 0) return;
      chrome.contextMenus.create({
        id: OPEN_SORTPILE,
        contexts: ["action"],
        title: `Open sortpile to save ${waitingCount === 1 ? "1 page" : `${waitingCount} pages`}`,
      });
    });
  return latest;
}

/** Each is called while the browser still handles the click. */
export function onIconMenu(does: {
  readonly openPanel: (tab: chrome.tabs.Tab) => void;
  readonly openSortpile: () => void;
}): void {
  chrome.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
    if (menuItemId === OPEN_SORTPILE) does.openSortpile();
    if (menuItemId === SAVE_WITH_OPTIONS && tab !== undefined)
      does.openPanel(tab);
  });
}
