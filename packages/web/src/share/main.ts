// The entry of a Share link's page (SPEC §13.4), apart from the app's `main.ts`: nothing here opens the
// visitor's own data, or asks the server for anything but the copy.
import { mount } from "svelte";
import "../app.css";
import SharePage from "./SharePage.svelte";

const target = document.getElementById("app");
if (target === null) throw new Error("share.html has no #app element.");

// The same link with another key only changes the address after `#`, which loads nothing by itself.
addEventListener("hashchange", () => location.reload());

mount(SharePage, { target });
