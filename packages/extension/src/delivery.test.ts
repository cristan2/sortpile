import { MY_PILE_ID, type HandedPage, type PageResult } from "@sortpile/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Delivery, type Sortpile, type WaitingStore } from "./delivery.ts";
import type { WaitingPage } from "./store/waiting.ts";

const page = (id: string): HandedPage => ({
  id,
  targetUrl: `https://shop.example/${id}`,
  pile: MY_PILE_ID,
});
const ADDED: PageResult = {
  stored: true,
  outcome: { kind: "my-pile", item: { itemId: "i", change: "added" } },
};
const NOT_STORED: PageResult = { stored: false, reason: "not-stored" };
const INVALID: PageResult = { stored: false, reason: "invalid" };

let kept: Map<string, WaitingPage>;
let asked: { ids: string[]; waited: boolean }[];
let clock: number;
/** What sortpile does with the pages: it isn't open until a test says so. */
let answer: Sortpile["addPages"];
let isReady: Sortpile["isReady"];
let delivery: Delivery;

const store: WaitingStore = {
  read: async () => [...kept.values()].sort((a, b) => a.since - b.since),
  write: async (waiting) => void kept.set(waiting.page.id, waiting),
  remove: async (ids) => ids.forEach((id) => kept.delete(id)),
};
const start = () =>
  new Delivery(
    store,
    {
      isReady: () => isReady(),
      addPages: (pages, waited) => {
        asked.push({ ids: pages.map(({ id }) => id), waited });
        return answer(pages, waited);
      },
    },
    () => clock++,
  );
const waitingIds = async () =>
  (await delivery.waiting()).map(({ page }) => page.id);

beforeEach(() => {
  kept = new Map();
  asked = [];
  clock = 1;
  answer = async () => undefined;
  isReady = async () => true;
  delivery = start();
});

describe("deliver", () => {
  it("keeps the page until sortpile has answered that it is stored", async () => {
    answer = async () => {
      expect([...kept.keys()]).toEqual(["a"]);
      // Not counted as waiting while it is on its way.
      expect(await waitingIds()).toEqual([]);
      return [ADDED];
    };
    expect(await delivery.deliver(page("a"))).toEqual(ADDED);
    expect(kept.size).toBe(0);
  });

  it("lets the page wait when no answer comes, or it can't be stored now", async () => {
    expect(await delivery.deliver(page("a"))).toBe("waits");
    answer = async () => [NOT_STORED];
    expect(await delivery.deliver(page("b"))).toBe("waits");
    expect(await waitingIds()).toEqual(["a", "b"]);
  });

  it("gives up a page that sortpile can't take", async () => {
    answer = async () => [INVALID];
    expect(await delivery.deliver(page("a"))).toEqual(INVALID);
    expect(kept.size).toBe(0);
  });

  it("leaves a page waiting when the browser stops the script halfway", async () => {
    answer = () => new Promise(() => {});
    void delivery.deliver(page("a"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(asked).toEqual([{ ids: ["a"], waited: false }]);
    delivery = start();
    expect(await waitingIds()).toEqual(["a"]);
    answer = async () => [{ stored: true, outcome: { kind: "repeated" } }];
    await delivery.deliverWaiting();
    expect(kept.size).toBe(0);
  });

  it("doesn't hand a page to a sortpile that is still opening", async () => {
    isReady = async () => false;
    expect(await delivery.deliver(page("a"))).toBe("waits");
    expect(asked).toEqual([]);
  });

  it("counts a page as saved though the extension can't let go of it", async () => {
    answer = async () => [ADDED];
    const { remove } = store;
    store.remove = () => Promise.reject(new Error("Full"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await delivery.deliver(page("a"))).toEqual(ADDED);
    store.remove = remove;
  });
});

describe("deliverWaiting", () => {
  it("hands over all that wait, oldest first, and says that they waited", async () => {
    for (const id of ["c", "a", "b"]) await delivery.deliver(page(id));
    asked = [];
    answer = async (pages) => pages.map(() => ADDED);
    await delivery.deliverWaiting();
    expect(asked).toEqual([{ ids: ["c", "a", "b"], waited: true }]);
    expect(await waitingIds()).toEqual([]);
  });

  it("hands a page over again with the same id when its answer was lost", async () => {
    await delivery.deliver(page("a"));
    await delivery.deliverWaiting();
    answer = async () => [{ stored: true, outcome: { kind: "repeated" } }];
    await delivery.deliverWaiting();
    expect(asked.map(({ ids }) => ids)).toEqual([["a"], ["a"], ["a"]]);
    expect(kept.size).toBe(0);
  });

  it("keeps what isn't stored yet, and doesn't try again what sortpile can't take", async () => {
    for (const id of ["a", "b", "c"]) await delivery.deliver(page(id));
    answer = async () => [ADDED, INVALID, NOT_STORED];
    await delivery.deliverWaiting();
    expect(await delivery.waiting()).toMatchObject([
      { page: { id: "b" }, refused: true },
      { page: { id: "c" } },
    ]);
    asked = [];
    await delivery.deliverWaiting();
    expect(asked[0]!.ids).toEqual(["c"]);
  });

  it("leaves out a page the user removed while sortpile was looked for", async () => {
    for (const id of ["a", "b"]) await delivery.deliver(page(id));
    isReady = async () => {
      kept.delete("a");
      return true;
    };
    answer = async (pages) => pages.map(() => ADDED);
    await delivery.deliverWaiting();
    expect(asked.at(-1)!.ids).toEqual(["b"]);
  });

  it("hands over nothing while sortpile isn't ready", async () => {
    await delivery.deliver(page("a"));
    asked = [];
    isReady = async () => false;
    await delivery.deliverWaiting();
    expect(asked).toEqual([]);
    expect(await waitingIds()).toEqual(["a"]);
  });

  it("doesn't bring back a page the user removed while it was handed over", async () => {
    await delivery.deliver(page("a"));
    answer = async () => {
      kept.delete("a");
      return [INVALID];
    };
    await delivery.deliverWaiting();
    expect(kept.size).toBe(0);
  });

  it("leaves out a page that is being saved, and looks again when asked meanwhile", async () => {
    await delivery.deliver(page("a"));
    let finish!: (results: PageResult[]) => void;
    answer = () => new Promise((resolve) => (finish = resolve));
    const saving = delivery.deliver(page("b"));
    await new Promise((resolve) => setTimeout(resolve));
    const finishSaving = finish;
    const first = delivery.deliverWaiting();
    await new Promise((resolve) => setTimeout(resolve));
    expect(asked.at(-1)!.ids).toEqual(["a"]);
    finishSaving([NOT_STORED]);
    await saving;
    void delivery.deliverWaiting();
    answer = async (pages) => pages.map(() => ADDED);
    finish([ADDED]);
    await first;
    expect(asked.at(-1)!.ids).toEqual(["b"]);
    expect(kept.size).toBe(0);
  });

  it("hands over no more pages at once than a message takes", async () => {
    for (let id = 0; id < 101; id++) await delivery.deliver(page(`p${id}`));
    asked = [];
    answer = async (pages) => pages.map(() => ADDED);
    await delivery.deliverWaiting();
    expect(asked.map(({ ids }) => ids.length)).toEqual([100, 1]);
    expect(kept.size).toBe(0);
  });
});
