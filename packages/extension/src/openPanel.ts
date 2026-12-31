import { MENU_PAGE, PANEL_FOR_TAB, PANEL_PAGE } from "./manifest.ts";

/** The size of the window that stands in for the panel under the icon (default). */
const WINDOW_SIZE = { width: 360, height: 520 };

/**
 * Opens the save panel under the icon, or in a small window where the browser refuses. Nothing may come before
 * `openPopup`: Firefox allows it only while it handles the user's click. The caller then sets the icon's popup back.
 */
export async function openPanel(tab: chrome.tabs.Tab): Promise<void> {
  const set = chrome.action.setPopup({ popup: PANEL_PAGE });
  try {
    await Promise.all([set, chrome.action.openPopup()]);
  } catch {
    await chrome.windows.create({
      url: `${MENU_PAGE}?${PANEL_FOR_TAB}=${tab.id}`,
      type: "popup",
      ...WINDOW_SIZE,
    });
  }
}
