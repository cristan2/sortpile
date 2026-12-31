// The content script in sortpile's own pages: it passes the background script's questions to the app's entry point
// and its answers back (SPEC §18.10). The pages at this address are sortpile's, so the answer is taken as it is.
import {
  ENTRY_POINT_VERSION,
  type EntryPointAnswer,
  type EntryPointQuestion,
  type EntryPointReady,
  type EntryPointRequest,
} from "@sortpile/core";
import type { BridgeRequest } from "./messages.ts";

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
      const answer = data as Partial<EntryPointAnswer | EntryPointReady> | null;
      // Asked before the app listened, so it was lost.
      if (answer?.sortpile === "ready" && question.kind === "hello") send();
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
