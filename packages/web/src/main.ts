import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { IndexedDbStorage } from "./storage/indexedDb.ts";
import { requestPersistence } from "./storage/persistence.ts";

const target = document.getElementById("app");
if (target === null) throw new Error("index.html has no #app element.");

mount(App, { target });

/** The app's one storage. B4a loads the data from it and writes each operation through it. */
export const storage = IndexedDbStorage.open();
storage.then(requestPersistence).catch((error: unknown) => {
  console.error("sortpile could not set up its storage.", error);
});
