// Saves the page in a tab to sortpile, and says on the icon what became of it (SPEC §19.1, §19.4).
import type { HandedPage, PageDestination, PageResult } from "@sortpile/core";
import { Delivery, type Sortpile } from "./delivery.ts";
import { showMark, showWaiting, type Mark } from "./icon.ts";
import { updateIconMenu } from "./iconMenu.ts";
import { readTab } from "./page/readTab.ts";
import { keepBoardsCopy } from "./sortpile/boardsCopy.ts";
import { ANSWER_TIMEOUT_MS, askSortpile } from "./sortpile/tabs.ts";
import { readWaiting, removeWaiting, writeWaiting } from "./store/waiting.ts";

/** How long sortpile may take to add the pages that waited, which can be many (default). Nobody waits for it. */
const WAITED_TIMEOUT_MS = 20_000;

const sortpile: Sortpile = {
  isReady: async () => (await askSortpile({ kind: "hello" }))?.ready === true,
  addPages: async (pages, waited) =>
    (
      await askSortpile(
        { kind: "addPages", pages, waited },
        waited ? WAITED_TIMEOUT_MS : ANSWER_TIMEOUT_MS,
      )
    )?.pages,
};

const delivery = new Delivery(
  { read: readWaiting, write: writeWaiting, remove: removeWaiting },
  sortpile,
);

/** Saves the page. Without a `destination`, it goes to My pile alone. */
export async function save(
  tab: chrome.tabs.Tab,
  destination: PageDestination | undefined,
): Promise<void> {
  const read = await readTab(tab);
  if (read === undefined) return showMark("failed");
  await savePage({
    ...read.page,
    ...(destination !== undefined && { destination }),
  });
}

/** Saves a page that was read. With `move`, a Card that is on its Board already goes to its destination. */
export async function savePage(page: HandedPage, move = false): Promise<void> {
  const result = await delivery.deliver(page);
  // sortpile may have opened meanwhile, or only be slow.
  if (result === "waits") return deliverWaiting();
  await showMark(move ? await moveCard(page, result) : markOf(result));
  // sortpile has answered, so nothing that goes wrong from here on makes the page unsaved.
  await followUp(page, result).catch(logError);
}

/** Moves the Card that the answer names, and gives the mark for that. */
async function moveCard(
  { destination }: HandedPage,
  result: PageResult,
): Promise<Mark> {
  if (
    !result.stored ||
    result.outcome.kind !== "already-placed" ||
    destination === undefined
  )
    return markOf(result);
  const { cardId } = result.outcome;
  const answer = await askSortpile({ kind: "moveCard", cardId, destination });
  // The page is stored either way, so a Card that stayed is no failure to save.
  return answer?.moved === true ? "saved" : markOf(result);
}

async function followUp(page: HandedPage, result: PageResult): Promise<void> {
  // sortpile is open, so nothing has to wait any longer.
  await deliverWaiting();
  if (!wasRefused(result) && !lostEdits(page, result)) return;
  // The icon can't say that the List is gone or its Board locked, or that what the user typed was dropped. Handed
  // over again as one that waited, the page isn't added twice, and sortpile says itself what became of it (§18.8).
  // Last, as each page added takes the message before it away. The menu then needs new names.
  await sortpile.addPages([page], true);
  await keepBoardsCopy();
}

/** Hands over the pages that wait, if sortpile is open. */
export async function deliverWaiting(): Promise<void> {
  try {
    // First, as looking for sortpile can take seconds.
    await updateWaiting();
    if ((await delivery.waiting()).length === 0) return;
    await delivery.deliverWaiting();
    await updateWaiting();
  } catch (error) {
    // They still wait, for the next time.
    logError(error);
  }
}

function logError(error: unknown): void {
  console.error("Waiting pages could not be handed over.", error);
}

/** Shows on the icon and in its menu how many pages aren't in sortpile. */
export async function updateWaiting(): Promise<void> {
  const outside = await delivery.waiting();
  const refused = outside.filter((page) => page.refused).length;
  const waiting = outside.length - refused;
  await Promise.all([showWaiting(waiting, refused), updateIconMenu(waiting)]);
}

/** Whether the page went to My pile because its destination couldn't take it (§18.7). */
const wasRefused = (result: PageResult) =>
  result.stored &&
  result.outcome.kind === "my-pile" &&
  result.outcome.refused !== undefined;

/**
 * Whether what the user typed went nowhere: only a Source's Item is on the Board, which a page never changes
 * (§18.6).
 */
export const lostEdits = (page: HandedPage, result: PageResult) =>
  result.stored &&
  result.outcome.kind === "already-placed" &&
  result.outcome.item === undefined &&
  [page.type, page.manualPreview, page.manualPrice, page.userTags].some(
    (typed) => typed !== undefined,
  );

/** The mark for sortpile's answer (§19.4.4). */
export function markOf(result: PageResult): Mark {
  if (!result.stored) return "failed";
  const { outcome } = result;
  switch (outcome.kind) {
    case "list":
    case "new-list":
    case "repeated": // This very page was stored by a handover whose answer was lost.
      return "saved";
    case "already-placed":
      return "already-there";
    case "my-pile":
      return outcome.item.change === "added" ? "saved" : "already-there";
  }
}
