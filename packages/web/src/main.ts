import { createIdGenerator, type Context } from "@sortpile/core";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import StartupError from "./StartupError.svelte";
import { AppStore } from "./state/store.svelte.ts";
import { IndexedDbStorage } from "./storage/indexedDb.ts";
import { requestPersistence } from "./storage/persistence.ts";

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
    const store = new AppStore(await storage.load(), storage, ctx);
    mount(App, {
      target,
      props: { store, persisted: () => storage.persisted() },
    });
  } catch (error) {
    console.error("sortpile could not load its data.", error);
    const message = error instanceof Error ? error.message : String(error);
    mount(StartupError, { target, props: { message } });
  }
}

void start(target);
