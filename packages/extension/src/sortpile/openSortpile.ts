import { SORTPILE_HOME, SORTPILE_PAGES } from "../manifest.ts";

/** Goes to sortpile's tab, or opens one. */
export async function openSortpile(): Promise<void> {
  const tabs = await chrome.tabs.query({
    url: [...SORTPILE_PAGES[SORTPILE_MODE]],
  });
  // A Share link's page is at sortpile's address too, and isn't the app.
  const open = tabs
    .filter(({ url }) => new URL(url ?? "about:blank").pathname === "/")
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
  if (open?.id === undefined) {
    await chrome.tabs.create({ url: SORTPILE_HOME[SORTPILE_MODE] });
    return;
  }
  await chrome.tabs.update(open.id, { active: true });
  await chrome.windows.update(open.windowId, { focused: true });
}
