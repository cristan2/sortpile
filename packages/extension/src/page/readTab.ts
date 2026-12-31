import { MAX_IMAGE_URL_LENGTH, type HandedPage } from "@sortpile/core";
import {
  LOAD_WAIT_MS,
  MAX_IMAGES,
  MIN_IMAGE_SIZE,
  pageOf,
  READ_TIMEOUT_MS,
} from "./page.ts";
import { readDom, type ReadPage } from "./readDom.ts";

export interface TabPage {
  readonly page: HandedPage;
  /** The images to pick from, the page's own first (§19.2.3). */
  readonly images: readonly string[];
}

/** The page in the tab the user clicked on, or undefined when it can't be saved. */
export async function readTab(
  tab: chrome.tabs.Tab,
): Promise<TabPage | undefined> {
  const { id: tabId, url, title } = tab;
  if (tabId === undefined || url === undefined) return undefined;
  // A page whose script is stuck, or that shows an `alert`, never answers.
  const timeout = new Promise<undefined>((resolve) =>
    setTimeout(resolve, READ_TIMEOUT_MS),
  );
  const answer = await Promise.race([readIn(tabId), timeout]);
  // The tab may have gone on to another page since the click.
  const read = answer?.url === url ? answer : undefined;
  const page = pageOf(crypto.randomUUID(), url, title ?? "", read, Date.now());
  if (page === undefined) return undefined;
  const own = page.preview?.imageUrl;
  const others = (read?.images ?? []).filter(
    (image) => image.length <= MAX_IMAGE_URL_LENGTH,
  );
  return {
    page,
    images: [...new Set([...(own === undefined ? [] : [own]), ...others])],
  };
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
