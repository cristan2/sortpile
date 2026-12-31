import { createIdGenerator, type Context } from "@sortpile/core";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { isDebugMode, loadInspector } from "./debug.ts";
import { DATA_LOADED_MARK, markBoardRendered } from "./perfMarks.ts";
import { openEntryPoint } from "./entry/entryPoint.ts";
import { ShareLinks } from "./share/shareLinks.ts";
import StartupError from "./StartupError.svelte";
import { AppStore } from "./state/store.svelte.ts";
import { IndexedDbStorage } from "./storage/indexedDb.ts";
import { requestPersistence } from "./storage/persistence.ts";
import { openSyncChannel } from "./sync/browser.ts";
import { takeReturn } from "./sync/dropbox/signIn.ts";
import { STARTUP_WAIT_MS, Sync } from "./sync/sync.svelte.ts";

const target = document.getElementById("app");
if (target === null) throw new Error("index.html has no #app element.");

const ctx: Context = {
  newId: createIdGenerator((count) =>
    crypto.getRandomValues(new Uint8Array(count)),
  ),
  now: () => Date.now(),
};

/** Opens the app's one storage, loads the data and shows it; or says why it can't. */
async function start(target: HTMLElement): Promise<void> {
  try {
    // Before anything else: a return from Dropbox has a one-time code in the address (§17.1.1).
    const returned = takeReturn(location, history, sessionStorage);
    const storage = await IndexedDbStorage.open();
    requestPersistence(storage).catch((error: unknown) => {
      console.error("sortpile could not ask to keep its data.", error);
    });
    if (import.meta.env.DEV) {
      const { seedIfAsked } = await import("./dev/seed.ts");
      await seedIfAsked(storage);
    }
    const state = await storage.load();
    if (import.meta.env.DEV) performance.mark(DATA_LOADED_MARK);
    const store = new AppStore(state, storage, ctx, () => storage.persisted());
    store.fillStoreCountry();
    store.createStarterBoard();
    // Debug mode only (§16.1): a normal load neither waits for nor fetches anything of the Inspector.
    const inspector = isDebugMode()
      ? await loadInspector(() => store.storeCountry)
      : undefined;
    const sync = new Sync(store, storage);
    const shareLinks = new ShareLinks(storage, store.device);
    mount(App, { target, props: { store, sync, shareLinks, inspector } });
    // After the Board, whose render has a budget (§14.1). A download that another tab took in between is
    // still noticed: this tab's next write is refused, and the data loaded again.
    const channel = openSyncChannel(store);
    // Not waited for: the first paint shows nothing about signing in. Asked before the rest, which may use
    // up the request limit (§12.8).
    void store.loadAccess();
    // The automatic refreshes wait for the first check, whose download would undo them (§17.2.4). With
    // Sync off there is nothing to wait for.
    const checked = Promise.race([
      sync.start(channel, returned),
      new Promise((resolve) => setTimeout(resolve, STARTUP_WAIT_MS)),
    ]);
    void checked.then(() => store.refreshDue());
    // Pages handed over wait for it too, for the same reason (§18.9).
    openEntryPoint(store, checked, () => sync.holdOver());
    void store.loadCatalogEntries();
    void store.loadPreviews();
    // Last, so that its request never goes out before those the Cards need more.
    void store.loadCompletionTimes();
    void shareLinks.start();
    if (import.meta.env.DEV) markBoardRendered();
  } catch (error) {
    console.error("sortpile could not load its data.", error);
    const message = error instanceof Error ? error.message : String(error);
    mount(StartupError, { target, props: { message } });
  }
}

void start(target);
