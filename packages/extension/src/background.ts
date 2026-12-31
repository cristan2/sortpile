// The extension's background script: a click on its icon saves the page the user is on (SPEC §19.1). The browser
// stops it when it is idle and starts it again for an event, so it keeps nothing in memory that matters.
import { choiceOf } from "./destination.ts";
import { MENU_PAGE } from "./manifest.ts";
import { showMark } from "./icon.ts";
import { onIconMenu } from "./iconMenu.ts";
import type { ExtensionRequest } from "./requests.ts";
import { deliverWaiting, save, updateWaiting } from "./save.ts";
import { openSortpile } from "./sortpile/openSortpile.ts";
import { readStored } from "./store/store.ts";
import { isAboutWaiting } from "./store/waiting.ts";

/** Opens the menu on a click, or takes it away when the defaults say where the page goes (§19.1.1). */
async function chooseClick(): Promise<void> {
  const { kind } = choiceOf(await readStored());
  await chrome.action.setPopup({ popup: kind === "chosen" ? "" : MENU_PAGE });
}

/** The browser forgets what the icon shows when it closes, and a page may have been left halfway. */
function start(): void {
  void chooseClick();
  void deliverWaiting();
}
start();
// Starts this script with the browser.
chrome.runtime.onStartup.addListener(() => {});

chrome.storage.onChanged.addListener((changes) => {
  if (isAboutWaiting(Object.keys(changes))) void updateWaiting();
  else void chooseClick();
});

onIconMenu(() => void openSortpile().then(deliverWaiting));
// The user allowed sortpile's address again (`WaitingPages`): a tab of it that is open gets its bridge now.
chrome.permissions.onAdded.addListener(() => void deliverWaiting());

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

chrome.runtime.onMessage.addListener((request: ExtensionRequest) => {
  switch (request.kind) {
    case "save":
      return orShowFailure(
        chrome.tabs
          .get(request.tabId)
          .then((tab) => save(tab, request.destination)),
      );
    case "sortpile-open":
      void deliverWaiting();
  }
});
