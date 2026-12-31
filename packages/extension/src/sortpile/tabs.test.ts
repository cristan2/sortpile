import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BridgeRequest } from "./messages.ts";
import { askSortpile } from "./tabs.ts";

/** What each tab does with a question: answers, says nothing, or has no bridge until one is put there. */
type Behaviour = "app" | "silent" | "no-bridge";

let asked: number[];

function openTabs(...tabs: { lastAccessed: number; is: Behaviour }[]): void {
  const bridged = new Set(
    tabs.flatMap(({ is }, id) => (is === "no-bridge" ? [] : [id])),
  );
  vi.stubGlobal("chrome", {
    tabs: {
      query: () =>
        Promise.resolve(
          tabs.map(({ lastAccessed }, id) => ({ id, lastAccessed })),
        ),
      sendMessage: (id: number, { question }: BridgeRequest) => {
        if (!bridged.has(id)) return Promise.reject(new Error("No receiver"));
        if (tabs[id]!.is === "silent") return new Promise(() => {});
        if (question.kind !== "hello") asked.push(id);
        return Promise.resolve({ ok: true, answer: {} });
      },
    },
    scripting: {
      executeScript: ({ target }: { target: { tabId: number } }) => {
        bridged.add(target.tabId);
        return Promise.resolve();
      },
    },
  });
}

const ask = async () => {
  const answer = askSortpile({ kind: "boards" });
  await vi.runAllTimersAsync();
  return answer;
};

beforeEach(() => {
  asked = [];
  vi.stubGlobal("SORTPILE_MODE", "development");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks only the tab used last", async () => {
  openTabs(
    { lastAccessed: 1, is: "app" },
    { lastAccessed: 3, is: "no-bridge" },
    { lastAccessed: 2, is: "app" },
  );
  expect(await ask()).toEqual({});
  expect(asked).toEqual([1]);
});

it("passes over a tab at sortpile's address that isn't the app", async () => {
  openTabs({ lastAccessed: 1, is: "app" }, { lastAccessed: 2, is: "silent" });
  expect(await ask()).toEqual({});
  expect(asked).toEqual([0]);
});

it("gives up when no tab answers", async () => {
  openTabs({ lastAccessed: 1, is: "silent" });
  expect(await ask()).toBeUndefined();
  openTabs();
  expect(await ask()).toBeUndefined();
  expect(asked).toEqual([]);
});
