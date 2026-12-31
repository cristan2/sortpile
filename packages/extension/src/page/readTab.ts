import type { HandedPage } from "@sortpile/core";
import { MAX_IMAGES, MIN_IMAGE_SIZE, pageOf } from "./page.ts";
import { readDom, type ReadPage } from "./readDom.ts";

/** The page in the tab the user clicked on, or undefined when it can't be saved. */
export async function readTab(
  tab: chrome.tabs.Tab,
): Promise<HandedPage | undefined> {
  const { id: tabId, url, title } = tab;
  if (tabId === undefined || url === undefined) return undefined;
  const read = await readIn(tabId);
  return pageOf(crypto.randomUUID(), url, title ?? "", read, Date.now());
}

/** What the page in the tab gives, or undefined when the browser doesn't let us read it. */
async function readIn(tabId: number): Promise<ReadPage | undefined> {
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: readDom,
      args: [{ minSize: MIN_IMAGE_SIZE, maxCount: MAX_IMAGES }],
      // Without waiting for a page that is still loading its last images.
      injectImmediately: true,
    });
    return frame?.result ?? undefined;
  } catch {
    return undefined;
  }
}
