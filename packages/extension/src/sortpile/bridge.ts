// The content script in sortpile's own pages: it passes the background script's questions to the app's entry point
// and its answers back (SPEC §18.10). The pages at this address are sortpile's, so the answer is taken as it is.
import {
  ENTRY_POINT_VERSION,
  type EntryPointAnswer,
  type EntryPointQuestion,
  type EntryPointReady,
  type EntryPointRequest,
} from "@sortpile/core";
import { writeStored, type BoardsCopy } from "../store/store.ts";
import { tellBackground } from "../requests.ts";
import type { BridgeRequest } from "./messages.ts";

/** How long the app may take to name its Boards, and to say that it takes pages. */
const COPY_TIMEOUT_MS = 3_000;

/** Set by the bridge that runs in this tab: whether its extension is still there. */
const scope = globalThis as { sortpileBridge?: () => boolean };

/** False once the extension was reloaded or updated: the new one can't reach this bridge. */
const isAlive = () => Boolean(chrome.runtime?.id);

// A tab that was open before the extension was installed gets the bridge when it is first needed, which may be at
// the same time as the browser puts it there.
if (scope.sortpileBridge?.() !== true) {
  scope.sortpileBridge = isAlive;
  chrome.runtime.onMessage.addListener(
    ({ question, timeoutMs }: BridgeRequest, _sender, answer) => {
      void ask(question, timeoutMs).then(answer);
      // The answer comes later.
      return true;
    },
  );
  // As sortpile opens, and each time the user turns to it or to something else.
  void catchUp();
  window.addEventListener("message", ({ source, data }: MessageEvent) => {
    if (source === window && isReady(data)) void catchUp();
  });
  window.addEventListener("focus", () => void catchUp());
  window.addEventListener("blur", () => void catchUp());
  document.addEventListener("visibilitychange", () => void catchUp());
}

/** Copies the names, for when sortpile isn't open (§19.4.3), and has the pages that wait handed over (§19.4.2). */
async function catchUp(): Promise<void> {
  if (!isAlive()) return;
  // Its failure, such as a full storage, must not keep the pages here.
  keepCopy().catch((error: unknown) => console.error(error));
  const hello = await ask({ kind: "hello" }, COPY_TIMEOUT_MS);
  if (
    isAlive() &&
    hello?.ok === true &&
    "ready" in hello.answer &&
    hello.answer.ready
  )
    await tellBackground({ kind: "sortpile-open" });
}

async function keepCopy(): Promise<void> {
  const message = await ask({ kind: "boards" }, COPY_TIMEOUT_MS);
  if (message?.ok === true && isAlive())
    await writeStored({ boardsCopy: message.answer as BoardsCopy });
}

/** Whether the app says that it takes pages now. */
function isReady(data: unknown): boolean {
  return (data as Partial<EntryPointReady> | null)?.sortpile === "ready";
}

/** The app's answer, or null when it gives none in time. */
function ask(
  question: EntryPointQuestion,
  timeoutMs: number,
): Promise<EntryPointAnswer | null> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const end = (answer: EntryPointAnswer | null) => {
      clearTimeout(timer);
      window.removeEventListener("message", listen);
      resolve(answer);
    };
    const listen = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (source !== window || origin !== location.origin) return;
      // Asked before the app listened, so it was lost.
      if (isReady(data) && question.kind === "hello") send();
      const answer = data as Partial<EntryPointAnswer> | null;
      if (answer?.sortpile === "answer" && answer.id === id)
        end(answer as EntryPointAnswer);
    };
    const timer = setTimeout(end, timeoutMs, null);
    window.addEventListener("message", listen);
    const request: EntryPointRequest = {
      sortpile: "request",
      version: ENTRY_POINT_VERSION,
      id,
      question,
    };
    const send = () => window.postMessage(request, location.origin);
    send();
  });
}
