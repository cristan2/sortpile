import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { IndexedDbStorage } from "./storage/indexedDb.ts";
import { requestPersistence } from "./storage/persistence.ts";

const target = document.getElementById("app");
if (target === null) throw new Error("index.html has no #app element.");

mount(App, { target });

// B4a loads the data and writes each operation through this storage.
void IndexedDbStorage.open().then(requestPersistence);
