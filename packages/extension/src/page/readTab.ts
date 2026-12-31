import type { HandedPage } from "@sortpile/core";
import {
  LOAD_WAIT_MS,
  MAX_IMAGES,
  MIN_IMAGE_SIZE,
  pageOf,
  READ_TIMEOUT_MS,
} from "./page.ts";
import { readDom, type ReadPage } from "./readDom.ts";

/** The page in the tab the user clicked on, or undefined when it can't be saved. */
export async function readTab(
  tab: chrome.tabs.Tab,
): Promise<HandedPage | undefined> {
  const { id: tabId, url, title } = tab;
  if (tabId === undefined || url === undefined) return undefined;
  // A page whose script is stuck, or that shows an `alert`, never answers.
  const timeout = new Promise<undefined>((resolve) =>
    setTimeout(resolve, READ_TIMEOUT_MS),
  );
  const read = await Promise.race([readIn(tabId), timeout]);
  return pageOf(
    crypto.randomUUID(),
    url,
    title ?? "",
    // The tab may have gone on to another page since the click.
    read?.url === url ? read : undefined,
    Date.now(),
  );
}

/** What the page in the tab gives, or undefined when the browser doesn't let us read it. */
async function readIn(tabId: number): Promise<ReadPage | undefined> {
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: readDom,
      args: [
        {
          minImageSize: MIN_IMAGE_SIZE,
          maxImages: MAX_IMAGES,
          loadWaitMs: LOAD_WAIT_MS,
        },
      ],
      // The reader does its own waiting, for no longer than it is told.
      injectImmediately: true,
    });
    return frame?.result ?? undefined;
  } catch {
    return undefined;
  }
}
