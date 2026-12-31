// Hands pages over so that none is lost and none is added twice (SPEC §19.4.1, §19.4.2).
import {
  MAX_PAGES_PER_MESSAGE,
  type HandedPage,
  type Id,
  type PageResult,
} from "@sortpile/core";
import type { WaitingPage } from "./store/waiting.ts";

export interface WaitingStore {
  /** Oldest first. */
  read(): Promise<readonly WaitingPage[]>;
  write(waiting: WaitingPage): Promise<void>;
  remove(ids: readonly Id[]): Promise<void>;
}

export interface Sortpile {
  /** Whether one is open and takes pages. Finding that out can take seconds. */
  isReady(): Promise<boolean>;
  /**
   * Asks it to add pages. Undefined when none is open, or it doesn't answer in time: it may still add them then,
   * and their ids keep a second handover from adding them twice.
   */
  addPages(
    pages: readonly HandedPage[],
    waited: boolean,
  ): Promise<readonly PageResult[] | undefined>;
}

export class Delivery {
  readonly #store: WaitingStore;
  readonly #sortpile: Sortpile;
  readonly #now: () => number;
  /** Handed over by `deliver` right now, so not waiting yet. Lost when the browser stops the script: then they wait. */
  readonly #inFlight = new Set<Id>();
  #delivering: Promise<void> | undefined;
  #again = false;

  constructor(
    store: WaitingStore,
    sortpile: Sortpile,
    now: () => number = Date.now,
  ) {
    this.#store = store;
    this.#sortpile = sortpile;
    this.#now = now;
  }

  /** The pages that wait, oldest first, without those being handed over for the first time. */
  async waiting(): Promise<readonly WaitingPage[]> {
    const all = await this.#store.read();
    return all.filter(({ page }) => !this.#inFlight.has(page.id));
  }

  /**
   * Hands over a page the user just saved. It is kept first, and until sortpile has answered that it is stored.
   * `waits` when that didn't happen.
   */
  async deliver(page: HandedPage): Promise<PageResult | "waits"> {
    this.#inFlight.add(page.id);
    try {
      await this.#store.write({ page, since: this.#now() });
      // Not handed to one that is still opening, which would add it much later, also if the user had removed it.
      if (!(await this.#sortpile.isReady())) return "waits";
      const result = (await this.#sortpile.addPages([page], false))?.[0];
      if (result === undefined || isLater(result)) return "waits";
      // If it stays, it is handed over again and answered as repeated.
      await this.#store
        .remove([page.id])
        .catch((error: unknown) => console.error(error));
      return result;
    } finally {
      this.#inFlight.delete(page.id);
    }
  }

  /** Hands over all that wait. While it does, another call makes it look once more at the end. */
  deliverWaiting(): Promise<void> {
    if (this.#delivering !== undefined) {
      this.#again = true;
      return this.#delivering;
    }
    const delivering = this.#deliverWaiting();
    this.#delivering = delivering;
    return delivering;
  }

  async #deliverWaiting(): Promise<void> {
    try {
      do {
        this.#again = false;
        // Before the pages are read: the user may remove one while sortpile is looked for.
        if (!(await this.#sortpile.isReady())) continue;
        const waiting = (await this.waiting()).filter(
          ({ refused }) => !refused,
        );
        for (let at = 0; at < waiting.length; at += MAX_PAGES_PER_MESSAGE) {
          const some = waiting.slice(at, at + MAX_PAGES_PER_MESSAGE);
          const results = await this.#sortpile.addPages(
            some.map(({ page }) => page),
            true,
          );
          if (results === undefined) break;
          await this.#settle(some, results);
        }
      } while (this.#again);
    } finally {
      this.#delivering = undefined;
    }
  }

  async #settle(
    pages: readonly WaitingPage[],
    results: readonly PageResult[],
  ): Promise<void> {
    const stored = pages.filter((_, index) => results[index]?.stored === true);
    await this.#store.remove(stored.map(({ page }) => page.id));
    const refused = pages.filter((_, index) => {
      const result = results[index];
      return result?.stored === false && !isLater(result);
    });
    if (refused.length === 0) return;
    // The user may have removed one meanwhile.
    const left = new Set((await this.#store.read()).map(({ page }) => page.id));
    for (const waiting of refused)
      if (left.has(waiting.page.id))
        await this.#store.write({ ...waiting, refused: true });
  }
}

/** Whether sortpile can't store the page now, but may later. */
const isLater = (result: PageResult) =>
  !result.stored && result.reason === "not-stored";
