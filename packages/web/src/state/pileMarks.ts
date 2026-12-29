import {
  duplicatesIndex,
  pileIdsInOrder,
  type Id,
  type Item,
  type State,
} from "@sortpile/core";
import { markColor } from "../markColor.ts";
import { pileIdsOf, pileName } from "./piles.ts";

/** How many Pile marks a Card shows at most (SPEC §5.6.4) (default). */
export const MAX_PILE_MARKS = 3;

/** The Piles that hold a Card's Item or a Duplicate of it, as the Card shows them (§5.6.4). */
export interface CardPiles {
  /**
   * The CSS colour of each mark, at most `MAX_PILE_MARKS`, or undefined for a Pile without one, which takes
   * the muted text's.
   */
  readonly markColors: readonly (string | undefined)[];
  /** Every Pile by name, one per line, also those without a mark: the tooltip of each mark. */
  readonly tooltip: string;
  /** The same in one line, for a screen reader and the Card editor. */
  readonly label: string;
}

type PilesOf = (item: Item) => CardPiles;

/** What was made for each State, which is replaced whole on a change: the Lists of a Board share it (§14.1). */
const byState = new WeakMap<State, PilesOf>();

/**
 * Finds the Piles of any Item of this state: those that hold the Item itself, then those that hold only a
 * Duplicate, each in the panel's order. Items in the same Piles get the same object.
 */
export function cardPilesOf(state: State): PilesOf {
  let pilesOf = byState.get(state);
  if (pilesOf === undefined) {
    pilesOf = makePilesOf(state);
    byState.set(state, pilesOf);
  }
  return pilesOf;
}

function makePilesOf(state: State): PilesOf {
  const duplicates = duplicatesIndex(state.items);
  const order = pileIdsInOrder(state);
  const known = new Map<string, CardPiles>();
  return (item) => {
    const own = pileIdsOf(item);
    /** The Piles that hold a Duplicate, the Item's own among them. */
    const others = new Set<Id>();
    for (const id of duplicates.duplicatesOf(item.id)) {
      const duplicate = state.items[id];
      if (duplicate === undefined) continue;
      for (const pileId of pileIdsOf(duplicate)) others.add(pileId);
    }
    const key = JSON.stringify([own, [...others]]);
    let piles = known.get(key);
    if (piles === undefined) {
      piles = cardPiles(
        state,
        order.filter((id) => own.includes(id)),
        others,
        order,
      );
      known.set(key, piles);
    }
    return piles;
  };
}

function cardPiles(
  state: State,
  own: readonly Id[],
  withDuplicate: ReadonlySet<Id>,
  order: readonly Id[],
): CardPiles {
  const others = order.filter(
    (id) => withDuplicate.has(id) && !own.includes(id),
  );
  /** A Pile that holds the Item, and whether it holds a Duplicate of it too. */
  const ownName = (id: Id) =>
    pileName(state, id) + (withDuplicate.has(id) ? " (with a Duplicate)" : "");
  return {
    markColors: [...own, ...others]
      .slice(0, MAX_PILE_MARKS)
      .map((id) => markColor(state.settings.pileColors[id] ?? null)),
    tooltip: [
      ...own.map((id) => `In ${ownName(id)}`),
      ...others.map((id) => `Duplicate in ${pileName(state, id)}`),
    ].join("\n"),
    label: [
      ...(own.length === 0 ? [] : [`In ${own.map(ownName).join(", ")}`]),
      ...(others.length === 0
        ? []
        : [
            `Duplicates in ${others.map((id) => pileName(state, id)).join(", ")}`,
          ]),
    ].join(". "),
  };
}

/** Whether two show the same, so that a Card isn't rendered again for nothing (§14.1). */
export function sameCardPiles(a: CardPiles, b: CardPiles): boolean {
  return (
    a === b ||
    (a.tooltip === b.tooltip &&
      a.markColors.length === b.markColors.length &&
      a.markColors.every((color, index) => color === b.markColors[index]))
  );
}
