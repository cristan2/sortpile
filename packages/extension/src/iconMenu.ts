// The icon's right-click menu (SPEC §19.4.5).

const OPEN_SORTPILE = "open-sortpile";

let latest: Promise<unknown> = Promise.resolve();

/** Shows what fits the number of waiting pages. One change at a time, as each takes the old menu away first. */
export function updateIconMenu(waitingCount: number): Promise<unknown> {
  // Also after one that failed.
  latest = latest
    .catch(() => {})
    .then(async () => {
      await chrome.contextMenus.removeAll();
      if (waitingCount === 0) return;
      chrome.contextMenus.create({
        id: OPEN_SORTPILE,
        contexts: ["action"],
        title: `Open sortpile to save ${waitingCount === 1 ? "1 page" : `${waitingCount} pages`}`,
      });
    });
  return latest;
}

export function onIconMenu(openSortpile: () => void): void {
  chrome.contextMenus.onClicked.addListener(({ menuItemId }) => {
    if (menuItemId === OPEN_SORTPILE) openSortpile();
  });
}
