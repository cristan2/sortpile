// Makes the page to hand over from what was read of it (SPEC §19.2).
import {
  DEFAULT_PILE_ID,
  MAX_PAGE_NOTE_LENGTH,
  MAX_PAGE_URL_LENGTH,
  previewOfPage,
  withoutTracking,
  type FetchedPreview,
  type HandedPage,
} from "@sortpile/core";
import type { ReadPage } from "./readDom.ts";

/** An image is offered when both its sides have at least this many pixels (default). */
export const MIN_IMAGE_SIZE = 200;
/** The most images offered of one page (default). */
export const MAX_IMAGES = 20;
/** How long the reader waits for a page that is still arriving (default). */
export const LOAD_WAIT_MS = 1_500;
/** How long reading a page may take, that wait included, before it counts as one that can't be read (default). */
export const READ_TIMEOUT_MS = 2_500;

/**
 * The page at `url`, ready to hand over, or undefined when it can't be saved: its address isn't `http(s)`, or is
 * longer than sortpile takes. `read` is missing for a page the browser doesn't let us read, which is saved with
 * the tab's title (§19.1.4).
 */
export function pageOf(
  id: string,
  url: string,
  tabTitle: string,
  read: ReadPage | undefined,
  now: number,
): HandedPage | undefined {
  const targetUrl = withoutTracking(url);
  if (targetUrl === undefined || targetUrl.length > MAX_PAGE_URL_LENGTH)
    return undefined;
  const fetched = previewOfPage(
    {
      meta: new Map(read?.meta),
      title: read?.title || tabTitle,
      ...(read?.imageSrc !== undefined && { imageSrc: read.imageSrc }),
      jsonLd: read?.jsonLd ?? [],
    },
    new URL(targetUrl),
    now,
  );
  const note = read?.selection.trim().slice(0, MAX_PAGE_NOTE_LENGTH) ?? "";
  return {
    id,
    targetUrl,
    pile: DEFAULT_PILE_ID,
    ...(fetched !== undefined && previewAndType(fetched)),
    ...(note !== "" && { note }),
  };
}

function previewAndType({
  pageType,
  ...preview
}: FetchedPreview): Pick<HandedPage, "preview" | "pageType"> {
  return { preview, ...(pageType !== undefined && { pageType }) };
}
