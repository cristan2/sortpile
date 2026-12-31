// The extension's background script: a click on its icon saves the page the user is on (SPEC §19.1). The browser
// stops it when it is idle and starts it again for an event, so it keeps nothing in memory that matters.
import { choiceOf } from "./destination.ts";
import { MENU_PAGE } from "./manifest.ts";
import { showMark } from "./mark.ts";
import { save, type SaveRequest } from "./save.ts";
import { readStored } from "./store/store.ts";

/** Opens the menu on a click, or takes it away when the defaults say where the page goes (§19.1.1). */
async function chooseClick(): Promise<void> {
  const { kind } = choiceOf(await readStored());
  await chrome.action.setPopup({ popup: kind === "chosen" ? "" : MENU_PAGE });
}

// The browser forgets it when it closes.
void chooseClick();
chrome.runtime.onStartup.addListener(() => void chooseClick());
chrome.storage.onChanged.addListener(() => void chooseClick());

/** Whatever goes wrong, the icon says that the page isn't saved (§19.4.4). */
function orShowFailure(saving: Promise<unknown>): void {
  saving.catch((error: unknown) => {
    console.error("The page could not be saved.", error);
    return showMark("failed");
  });
}

/** Saves the page where the defaults say. */
async function saveByDefaults(tab: chrome.tabs.Tab): Promise<void> {
  const choice = choiceOf(await readStored());
  if (choice.kind === "chosen") return save(tab, choice.destination);
  // A default was lost a moment ago.
  await chooseClick();
  await chrome.action.openPopup();
}

// Only without the menu: until the browser has been told so, the menu opens and saves by itself.
chrome.action.onClicked.addListener((tab) =>
  orShowFailure(saveByDefaults(tab)),
);

chrome.runtime.onMessage.addListener((request: SaveRequest) =>
  orShowFailure(
    chrome.tabs
      .get(request.tabId)
      .then((tab) => save(tab, request.destination)),
  ),
);
