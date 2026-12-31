import { mount } from "svelte";
import { PANEL_FOR_TAB } from "../manifest.ts";
import { readStored } from "../store/store.ts";
import "./ui.css";
import Menu from "./Menu.svelte";
import SavePanel from "./SavePanel.svelte";

/** What a click on the icon opens (SPEC §19.1.1): the save panel, or the small menu when the user turned it off. */

/** Null unless the save panel is asked for; "" under the icon, and a tab's id in a window. */
const askedFor = new URLSearchParams(location.search).get(PANEL_FOR_TAB);

const tab = askedFor
  ? await chrome.tabs.get(Number(askedFor))
  : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const stored = await readStored();
if (askedFor !== null || stored.showCard)
  mount(SavePanel, { target: document.body, props: { tab, initial: stored } });
else mount(Menu, { target: document.body });
