import type {
  Board,
  Card,
  Id,
  Item,
  List,
  OwnPile,
  Settings,
  Source,
} from "./types.ts";

/** All user data, normalized: each entity kind keyed by id, plus the Settings record. */
export interface State {
  readonly boards: Readonly<Record<Id, Board>>;
  readonly lists: Readonly<Record<Id, List>>;
  readonly cards: Readonly<Record<Id, Card>>;
  readonly items: Readonly<Record<Id, Item>>;
  readonly sources: Readonly<Record<Id, Source>>;
  /** The Own piles the user made. My pile isn't among them. */
  readonly piles: Readonly<Record<Id, OwnPile>>;
  readonly settings: Settings;
}

/** The entity kinds of `State` that are keyed by id. */
export type Collection =
  "boards" | "lists" | "cards" | "items" | "sources" | "piles";

export const collections: readonly Collection[] = [
  "boards",
  "lists",
  "cards",
  "items",
  "sources",
  "piles",
];

/** The record type stored in a collection. */
export type RecordOf<C extends Collection> = State[C][Id];

/**
 * The collections of `State`, or some of them, keyed by name. A generic function indexes it with its own
 * `C` to keep a collection and its record type together.
 */
export type CollectionMaps<C extends Collection = Collection> = {
  [K in C]: Readonly<Record<Id, RecordOf<K>>>;
};

export const defaultSettings: Settings = {
  theme: "system",
  pilesPanelOpen: true,
  openPileId: null,
  activeBoardId: null,
  boardOrder: [],
  pilesPanelOrder: [],
  pileSorts: {},
  pileFilters: {},
  pileColors: {},
  typeMappings: {},
};

/** The state of a first run: no data, default Settings. */
export function emptyState(): State {
  return {
    boards: {},
    lists: {},
    cards: {},
    items: {},
    sources: {},
    piles: {},
    settings: defaultSettings,
  };
}
