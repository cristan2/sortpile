// Finds the open sortpile and asks it questions (SPEC §19.4.1).
import type {
  EntryPointAnswer,
  EntryPointAnswers,
  EntryPointQuestion,
} from "@sortpile/core";
import { BRIDGE_SCRIPT, SORTPILE_PAGES } from "../manifest.ts";
import { firstInOrder } from "./firstInOrder.ts";
import type { BridgeRequest } from "./messages.ts";

/** How long sortpile may take to answer (default). */
export const ANSWER_TIMEOUT_MS = 3_000;
/**
 * How long the tab used last may take to say it is sortpile, before another that has said so is taken (default).
 * Not every tab at sortpile's address is the open app: the landing page and a Share link's page never answer.
 */
export const LAST_USED_TIMEOUT_MS = 500;

/**
 * Asks a question of the sortpile tab used last. Undefined when none is open, or none answers within
 * `timeoutMs`, the time to find it included.
 */
export async function askSortpile<K extends EntryPointQuestion["kind"]>(
  question: EntryPointQuestion & { readonly kind: K },
  timeoutMs = ANSWER_TIMEOUT_MS,
): Promise<EntryPointAnswers[K] | undefined> {
  const deadline = Date.now() + timeoutMs;
  const tabId = await openSortpile();
  const timeLeft = deadline - Date.now();
  return tabId === undefined || timeLeft <= 0
    ? undefined
    : askTab<K>(tabId, question, timeLeft);
}

/** Whether an open sortpile takes pages now. One that is signed out doesn't. */
export const isConnected = async (): Promise<boolean> =>
  (await askSortpile({ kind: "hello" }))?.ready === true;

/** The sortpile tab used last, of those where the app is open. */
async function openSortpile(): Promise<number | undefined> {
  const tabs = await chrome.tabs.query({
    url: [...SORTPILE_PAGES[SORTPILE_MODE]],
    // Unloaded by the browser to save memory: nothing runs in it.
    discarded: false,
  });
  const answers = tabs
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
    .flatMap(({ id }) => (id === undefined ? [] : [id]))
    .map(async (id) => {
      const hello = await askTab(id, { kind: "hello" }, ANSWER_TIMEOUT_MS);
      return hello && id;
    });
  return firstInOrder(answers, LAST_USED_TIMEOUT_MS);
}

/** The app's answer in this tab, or undefined when it gives none in time, or can't answer. */
async function askTab<K extends EntryPointQuestion["kind"]>(
  tabId: number,
  question: EntryPointQuestion & { readonly kind: K },
  timeoutMs: number,
): Promise<EntryPointAnswers[K] | undefined> {
  const request: BridgeRequest = { question, timeoutMs };
  const send = (): Promise<EntryPointAnswer | null> =>
    chrome.tabs.sendMessage(tabId, request);
  const answering = send()
    .catch(async () => {
      // No bridge there yet: the tab was open before the extension was installed.
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [BRIDGE_SCRIPT],
        injectImmediately: true,
      });
      return send();
    })
    // A tab that shows an error page, or was closed meanwhile, doesn't answer.
    .catch(() => null);
  const timeout = new Promise<null>((resolve) =>
    setTimeout(resolve, timeoutMs, null),
  );
  const message = await Promise.race([answering, timeout]);
  return message?.ok === true
    ? (message.answer as EntryPointAnswers[K])
    : undefined;
}
