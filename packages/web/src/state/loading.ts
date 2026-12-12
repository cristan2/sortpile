import type { Id, Item } from "@sortpile/core";
import type { Pile } from "./piles.ts";

/** How far a Pile's catalog entries and previews have loaded (§7.2). */
export interface PileLoading {
  /** The Items that waited since the bar appeared and have loaded, or have nothing more to load. */
  readonly loaded: number;
  /** The Items that waited since the bar appeared: it only grows while the bar shows. */
  readonly total: number;
}

/**
 * Counts, per Pile, the Items still waiting for a catalog entry or a preview. A Pile with Items waiting
 * has an entry; its `total` counts every Item that waited since the entry appeared, so the bar only moves
 * forward, and the entry goes when none waits. An Item in two Piles counts in each.
 */
export class LoadingTracker {
  /** The Items that waited since each Pile's entry appeared. */
  readonly #seen = new Map<Id, Set<Id>>();

  update(
    piles: readonly Pile[],
    isWaiting: (item: Item) => boolean,
  ): ReadonlyMap<Id, PileLoading> {
    const result = new Map<Id, PileLoading>();
    const live = new Set<Id>();
    for (const pile of piles) {
      const waiting = pile.items.filter(isWaiting);
      if (waiting.length === 0) continue;
      live.add(pile.id);
      let seen = this.#seen.get(pile.id);
      if (seen === undefined) this.#seen.set(pile.id, (seen = new Set()));
      for (const item of waiting) seen.add(item.id);
      result.set(pile.id, {
        loaded: seen.size - waiting.length,
        total: seen.size,
      });
    }
    for (const id of [...this.#seen.keys()])
      if (!live.has(id)) this.#seen.delete(id);
    return result;
  }
}

/** No Pile is loading. */
export const NOT_LOADING: ReadonlyMap<Id, PileLoading> = new Map();
