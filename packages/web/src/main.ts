import { createIdGenerator, type Context } from "@sortpile/core";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { isDebugMode, loadInspector } from "./debug.ts";
import { DATA_LOADED_MARK, markBoardRendered } from "./perfMarks.ts";
import StartupError from "./StartupError.svelte";
import { AppStore } from "./state/store.svelte.ts";
import { IndexedDbStorage } from "./storage/indexedDb.ts";
import { requestPersistence } from "./storage/persistence.ts";
import { openSyncChannel } from "./sync/browser.ts";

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
    mount(App, { target, props: { store, inspector } });
    // After the Board, whose render has a budget (§14.1). A download that another tab took in between is
    // still noticed: this tab's next write is refused, and the data loaded again.
    openSyncChannel(store);
    // Not waited for: the first paint shows nothing about signing in. Asked before the rest, which may use
    // up the request limit (§12.8).
    void store.loadAccess();
    void store.refreshDue();
    void store.loadCatalogEntries();
    void store.loadPreviews();
    if (import.meta.env.DEV) markBoardRendered();
  } catch (error) {
    console.error("sortpile could not load its data.", error);
    const message = error instanceof Error ? error.message : String(error);
    mount(StartupError, { target, props: { message } });
  }
}

void start(target);
