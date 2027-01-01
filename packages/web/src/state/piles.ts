import {
  defaultPileId,
  MY_PILE_ID,
  pileIdsInOrder,
  sortItems,
  textMatcher,
  type Board,
  type Card,
  type Id,
  type Item,
  type Sort,
  type Source,
  type State,
} from "@sortpile/core";

/** A Pile as the Piles panel shows it (§7.2). */
export interface Pile {
  /** `MY_PILE_ID`, or the id of the Own pile or the Source. */
  readonly id: Id;
  readonly name: string;
  /** In Pile order. */
  readonly items: readonly Item[];
  /** The Source that fills it; none for an Own pile. */
  readonly source?: Source;
}

export const MY_PILE_NAME = "My pile";

/** The Piles of the panel, the Own piles and one per Source, in the panel's order (§4.6). */
export function piles(state: State): Pile[] {
  const own = Map.groupBy(
    Object.values(state.items)
      .filter((item) => item.ownPileId !== undefined)
      // The order they were added in. Items added together share `createdAt`; ids are compared in plain
      // string order, as core's `addItemsFromLines` sorts them.
      .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
    (item) => item.ownPileId,
  );
  return pileIdsInOrder(state).map((id) => {
    const source = state.sources[id];
    return source === undefined
      ? { id, name: pileName(state, id), items: own.get(id) ?? [] }
      : {
          id,
          name: source.name,
          items: source.itemIds.flatMap((itemId) => state.items[itemId] ?? []),
          source,
        };
  });
}

/** What an Own pile is for what is added on a Board (§4.9), and what its menu can change. */
export interface DefaultRole {
  /** Said on the Pile's row: it takes what is added on the open Board, by its own choice or the main one. */
  readonly mark?: "default" | "default here";
  readonly canBeMain: boolean;
  readonly canBeBoards: boolean;
  /** It is the open Board's own, which can be cleared. */
  readonly isBoards: boolean;
}

/** An Own pile's `DefaultRole`, with the open Board if any. With My pile alone there is nothing to choose or say. */
export function defaultRole(
  state: State,
  board: Board | undefined,
  pileId: Id,
): DefaultRole {
  const choice = Object.keys(state.piles).length > 0;
  const isBoards = choice && board?.defaultPileId === pileId;
  const mark = isBoards ? "default here" : "default";
  return {
    ...(choice && defaultPileId(state, board) === pileId && { mark }),
    canBeMain: choice && defaultPileId(state) !== pileId,
    canBeBoards: choice && board !== undefined && !isBoards,
    isBoards,
  };
}

/** The Piles that the panel shows while `board` is open (§7.2): all of them when none is. */
export function shownPiles(
  all: readonly Pile[],
  board: Board | undefined,
): readonly Pile[] {
  const hidden = board?.hiddenPileIds;
  return hidden === undefined
    ? all
    : all.filter((pile) => !hidden.includes(pile.id));
}

/** Up to this many matches, the search of every Pile shows them all (§7.2): one letter can match thousands. */
export const PILES_SEARCH_SHOW_ALL_MAX = 200;

/** With more, how many each Pile shows until its "Show all" is clicked (§7.2). */
export const PILES_SEARCH_FIRST_ROWS = 30;

/** How many suggestions a List's add box renders at most (§7.4). */
export const ADD_BOX_MAX_SUGGESTIONS = 50;

/** What a search of every Pile found (§7.2). */
export interface PilesSearch {
  /** The Piles with a match to show, in the panel's order. */
  readonly groups: readonly {
    readonly pile: Pile;
    /** How many of the Pile's Items match, which may be more than `rows` holds. */
    readonly found: number;
    /** The matches to render, in the Pile's own sort. */
    readonly rows: readonly Item[];
  }[];
  /** The sum of the groups' `found`: an Item in two Piles counts in each. */
  readonly found: number;
  /** How many matches are left out because they are Placed. */
  readonly hiddenPlaced: number;
}

/** An Item in a Pile matches on its own text: it has no Card there to override or note it. */
export const NO_CARD = {} as Card;

/**
 * The Items of every Pile that match `query` and pass `passes` (the filter, §10.3), without those in
 * `hidden` (the Placed ones, unless they show), with at most `maxRows` rows over all the Piles.
 */
export function searchPiles(
  all: readonly Pile[],
  query: string,
  hidden: ReadonlySet<Id>,
  sorts: Readonly<Record<Id, Sort>>,
  maxRows: number = Infinity,
  passes: (item: Item) => boolean = () => true,
): PilesSearch {
  const matches = textMatcher(query);
  const groups: PilesSearch["groups"][number][] = [];
  let found = 0;
  let hiddenPlaced = 0;
  let room = maxRows;
  for (const pile of all) {
    const matching = pile.items.filter(
      (item) => passes(item) && matches(NO_CARD, item),
    );
    const shown = matching.filter((item) => !hidden.has(item.id));
    hiddenPlaced += matching.length - shown.length;
    if (shown.length === 0) continue;
    const rows = sortItems(shown, sorts[pile.id] ?? null).slice(0, room);
    room -= rows.length;
    found += shown.length;
    groups.push({ pile, found: shown.length, rows });
  }
  return { groups, found, hiddenPlaced };
}

/**
 * How many of a Pile's matches show in the search of every Pile (§7.2). `found` counts the matches of all
 * the Piles, collapsed ones too, so that collapsing one doesn't change the others. `inFull` is whether the
 * Pile's "Show all" was clicked.
 */
export function searchRowLimit(found: number, inFull: boolean): number {
  return inFull || found <= PILES_SEARCH_SHOW_ALL_MAX
    ? Infinity
    : PILES_SEARCH_FIRST_ROWS;
}

/** The Piles that hold this Item, in no particular order. */
export function pileIdsOf(item: Item): Id[] {
  const ids = item.origins.map((origin) => origin.sourceId);
  return item.ownPileId === undefined ? ids : [item.ownPileId, ...ids];
}

/** A Pile's name, by its id. */
export const pileName = (state: State, id: Id): string =>
  (state.sources[id] ?? state.piles[id])?.name ?? MY_PILE_NAME;

/** What deleting an Own pile reaches (§4.9), for the question before it. */
export interface PileDeletion {
  /** The Items it holds, which can move to My pile. */
  readonly items: number;
  /** Those that can be deleted instead: one that a Source delivers too only leaves the Pile. */
  readonly deleted: number;
  /** The Cards, on all Boards, that go with the deleted ones. */
  readonly cards: number;
  /** When it is the main default or some Boards' own (§4.9), what changes with it. */
  readonly defaults?: {
    readonly main: boolean;
    /** How many Boards it is the own default of. */
    readonly boards: number;
    /** The name of the Pile that takes its place. */
    readonly successor: string;
  };
}

export function pileDeletion(state: State, pileId: Id): PileDeletion {
  const held = Object.values(state.items).filter(
    (item) => item.ownPileId === pileId,
  );
  const deleted = new Set(
    held.filter((item) => item.origins.length === 0).map((item) => item.id),
  );
  const cards = Object.values(state.cards).filter((card) =>
    deleted.has(card.itemId),
  );
  const main = defaultPileId(state) === pileId;
  const boards = Object.values(state.boards).filter(
    (board) => board.defaultPileId === pileId,
  ).length;
  return {
    items: held.length,
    deleted: deleted.size,
    cards: cards.length,
    ...((main || boards > 0) && {
      defaults: {
        main,
        boards,
        successor: pileName(state, main ? MY_PILE_ID : defaultPileId(state)),
      },
    }),
  };
}

/** How many Cards an Item has, on all Boards: what deleting it removes too (§4.6). */
export function cardCount(state: State, itemId: Id): number {
  return Object.values(state.cards).filter((card) => card.itemId === itemId)
    .length;
}
