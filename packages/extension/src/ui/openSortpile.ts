import { SORTPILE_HOME } from "../manifest.ts";

/** Opens sortpile in a new tab. */
export async function openSortpile(): Promise<void> {
  await chrome.tabs.create({ url: SORTPILE_HOME[SORTPILE_MODE] });
}
