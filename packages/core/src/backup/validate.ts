import { isUrl } from "../model/item.ts";
import type { State } from "../model/state.ts";
import {
  catalogs,
  deckCompatibilities,
  filterChoices,
  filterFields,
  itemTypes,
  metadataModes,
  MY_PILE_ID,
  NO_OPEN_PILE_ID,
  productKinds,
  sourceKinds,
  storePlatforms,
  themes,
  type Board,
  type Card,
  type CatalogEntry,
  type Column,
  type FetchedCompletionTimes,
  type Item,
  type List,
  type ManualPreview,
  type Origin,
  type OwnPile,
  type Preview,
  type Price,
  type RowTitle,
  type Settings,
  type Sort,
  type Source,
  type StoreFacts,
  type GogProductQuery,
  type GoodreadsQuery,
  type IsbnQuery,
  type TitleYearQuery,
} from "../model/types.ts";
import { GOG_PRODUCT_ID, GOODREADS_BOOK_ID } from "../api/catalog.ts";
import { isCountryCode } from "../model/countries.ts";
import { isKnownCurrency } from "../model/currencies.ts";
import { isCompletionTime } from "../model/completion-time.ts";
import { isRuntime } from "../model/runtime.ts";
import { isCurrencyCode, isMinorAmount } from "../model/price.ts";
import { isOwnRating } from "../model/rating.ts";
import { isCardColor } from "../model/card-color.ts";
import { damaged } from "./errors.ts";
import { boardListIds } from "../model/columns.ts";
import { isOwnPile, isPile } from "../model/pile-order.ts";
import { omit, withDefaultPile, withHiddenPiles } from "../ops/helpers.ts";

/**
 * Checks that a Backup's data, already migrated to today's schema, really has the shape of `State`.
 * A file can be edited by hand or damaged, and bad data stored by a Restore would break the app on
 * every later load.
 */
export function checkState(data: unknown): State {
  state(data, "data");
  // The cast is safe: `state` has checked every field.
  const checked = data as State;
  checkReferences(checked);
  return withKnownOwnPiles(
    withKnownDefaults(withKnownHiddenPiles(withOpenPile(checked))),
  );
}

/** Puts the Items of an Own pile that doesn't exist in My pile, so that none is lost from sight. */
function withKnownOwnPiles(state: State): State {
  const items = Object.fromEntries(
    Object.entries(state.items).map(([id, item]) => [
      id,
      item.ownPileId === undefined || isOwnPile(state, item.ownPileId)
        ? item
        : { ...item, ownPileId: MY_PILE_ID },
    ]),
  );
  return { ...state, items };
}

/** Drops the Default Piles that name no Own pile, so that the next one in line takes their place (§4.9). */
function withKnownDefaults(state: State): State {
  const stale = (id: string | undefined) =>
    id !== undefined && !isOwnPile(state, id);
  const boards = Object.fromEntries(
    Object.entries(state.boards).map(([id, board]) => [
      id,
      stale(board.defaultPileId) ? withDefaultPile(board, null) : board,
    ]),
  );
  const settings = stale(state.settings.defaultPileId)
    ? omit(state.settings, "defaultPileId")
    : state.settings;
  return { ...state, boards, settings };
}

/** Drops the hidden Piles that name no Pile: like the open Pile, they only choose what to show. */
function withKnownHiddenPiles(state: State): State {
  const known = (id: string) => isPile(state, id);
  const boards = Object.fromEntries(
    Object.entries(state.boards).map(([id, board]) => [
      id,
      board.hiddenPileIds === undefined
        ? board
        : withHiddenPiles(board, board.hiddenPileIds.filter(known)),
    ]),
  );
  return { ...state, boards };
}

/**
 * Closes the open Pile when it names no Pile. This only chooses what to show, so a stale one is
 * no reason to refuse the Backup. (`originalSourceId` may name a deleted Source, §4.5.)
 */
function withOpenPile(state: State): State {
  const { openPileId } = state.settings;
  if (
    openPileId === null ||
    openPileId === NO_OPEN_PILE_ID ||
    isPile(state, openPileId)
  )
    return state;
  return { ...state, settings: { ...state.settings, openPileId: null } };
}

/** Throws a `BackupError` naming `path` when the value is wrong. */
type Check = (value: unknown, path: string) => void;

/** One check per field of `T`, so a field added to the model can't be forgotten here. */
type Shape<T> = { readonly [K in keyof Required<T>]: Check };

function fail(path: string): never {
  throw damaged(path);
}

const is =
  (test: (value: unknown) => boolean): Check =>
  (value, path) => {
    if (!test(value)) fail(path);
  };

const string = is((v) => typeof v === "string");
const nonEmptyString = is((v) => typeof v === "string" && v !== "");
const number = is((v) => typeof v === "number" && Number.isFinite(v));
const boolean = is((v) => typeof v === "boolean");
const nothing = is((v) => v === null);
const url = is((v) => typeof v === "string" && isUrl(v));

const oneOf = (...allowed: readonly string[]): Check =>
  is((v) => allowed.includes(v as string));

const optional =
  (check: Check): Check =>
  (value, path) => {
    if (value !== undefined) check(value, path);
  };

const nullable =
  (check: Check): Check =>
  (value, path) => {
    if (value !== null) check(value, path);
  };

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const array =
  (check: Check): Check =>
  (value, path) => {
    if (!Array.isArray(value)) fail(path);
    value.forEach((entry, index) => check(entry, `${path}[${index}]`));
  };

const object =
  <T>(shape: Shape<T>): Check =>
  (value, path) => {
    if (!isObject(value)) fail(path);
    for (const [key, check] of Object.entries<Check>(shape))
      check(value[key], `${path}.${key}`);
  };

/** Records keyed by their own id. */
const records =
  (check: Check): Check =>
  (value, path) => {
    if (!isObject(value)) fail(path);
    for (const [id, record] of Object.entries(value)) {
      check(record, `${path}.${id}`);
      if ((record as { id: unknown }).id !== id) fail(`${path}.${id}.id`);
    }
  };

const entity = { id: string, createdAt: number, updatedAt: number };

const titleYearQuery = object<TitleYearQuery>({ title: string, year: number });
const gogProductQuery = object<GogProductQuery>({
  gogProductId: is((v) => typeof v === "string" && GOG_PRODUCT_ID.test(v)),
});

const goodreadsId = is(
  (v) => typeof v === "string" && GOODREADS_BOOK_ID.test(v),
);
const isbnQuery = object<IsbnQuery>({
  isbn: string,
  goodreadsId: optional(goodreadsId),
});
const goodreadsQuery = object<Pick<GoodreadsQuery, "goodreadsId">>({
  goodreadsId,
});

/** A film's title and year, a GOG product id, or a book's ISBN or Goodreads book id: told apart by their fields. */
const catalogQuery: Check = (value, path) => {
  if (isObject(value) && "gogProductId" in value) gogProductQuery(value, path);
  else if (isObject(value) && "isbn" in value) isbnQuery(value, path);
  else if (isObject(value) && "goodreadsId" in value)
    goodreadsQuery(value, path);
  else titleYearQuery(value, path);
};
const ids = array(string);
const catalog = oneOf(...catalogs);

const price = object<Price>({
  amount: number,
  currency: string,
  originalAmount: optional(number),
  fetchedAt: number,
  country: optional(is(isCountryCode)),
});

/** A Manual price holds to the rule `editItem` enforces: whole, non-negative minor units and an ISO 4217 code. */
const manualPrice = object<Price>({
  amount: is(isMinorAmount),
  currency: is(isCurrencyCode),
  originalAmount: optional(is(isMinorAmount)),
  fetchedAt: number,
  // Typed, so it has no Store country; a backup that gives it one is still read.
  country: optional(is(isCountryCode)),
});

const storeFacts = object<StoreFacts>({
  platforms: optional(array(oneOf(...storePlatforms))),
  deckCompatibility: optional(oneOf(...deckCompatibilities)),
  vrOnly: optional(boolean),
  vrSupported: optional(boolean),
  hasDemo: optional(boolean),
  earlyAccess: optional(boolean),
  comingSoon: optional(boolean),
  productKind: optional(oneOf(...productKinds)),
});

/** A stored filter has an active field: with none, a Board's is `null` and a Pile has no entry. */
const activeFilter: Check = (value, path) => {
  if (!isObject(value)) fail(path);
  const active = Object.entries(value);
  if (active.length === 0) fail(path);
  for (const [field, choice] of active) {
    oneOf(...filterFields)(field, `${path}.${field}`);
    oneOf(...filterChoices)(choice, `${path}.${field}`);
  }
};

const board = object<Board>({
  ...entity,
  name: string,
  columns: array(object<Column>({ id: nonEmptyString, listIds: ids })),
  compact: boolean,
  simple: optional(is((value): value is true => value === true)),
  showPrices: boolean,
  locked: optional(is((value): value is true => value === true)),
  hiddenPileIds: optional(ids),
  defaultPileId: optional(string),
  color: optional(is(isCardColor)),
  filter: nullable(activeFilter),
  sort: nothing,
});

const list = object<List>({
  ...entity,
  boardId: string,
  title: string,
  color: optional(is(isCardColor)),
  cardIds: ids,
  filter: nothing,
  sort: nothing,
});

const card = object<Card>({
  ...entity,
  listId: string,
  itemId: string,
  titleOverride: optional(string),
  note: optional(string),
  color: optional(is(isCardColor)),
  checked: optional(is((value): value is true => value === true)),
});

const itemFields = object<Item>({
  ...entity,
  text: optional(string),
  targetUrl: optional(url),
  metadataMode: oneOf(...metadataModes),
  customMetadataUrl: optional(string),
  type: optional(oneOf(...itemTypes)),
  preview: optional(
    object<Preview>({
      title: string,
      site: string,
      authors: optional(array(string)),
      imageUrl: optional(string),
      rating: optional(number),
      ratingLabel: optional(string),
      releaseDate: optional(string),
      runtime: optional(is(isRuntime)),
      description: optional(string),
      price: optional(price),
      country: optional(is(isCountryCode)),
      storeFacts: optional(storeFacts),
      fetchedAt: number,
    }),
  ),
  manualPreview: optional(
    object<ManualPreview>({ title: string, imageUrl: optional(string) }),
  ),
  manualPrice: optional(manualPrice),
  catalogEntry: optional(
    object<CatalogEntry>({ catalog, id: string, url: string }),
  ),
  completionTimes: optional(
    object<FetchedCompletionTimes>({
      hastily: optional(is(isCompletionTime)),
      normally: optional(is(isCompletionTime)),
      completely: optional(is(isCompletionTime)),
      count: optional(number),
      gameId: string,
      fetchedAt: number,
    }),
  ),
  manualCompletionTime: optional(is(isCompletionTime)),
  catalogQuery: optional(catalogQuery),
  rowTitle: optional(
    object<RowTitle>({ title: string, authors: optional(array(string)) }),
  ),
  pageType: optional(string),
  providerTags: array(string),
  userTags: array(string),
  origins: array(
    object<Origin>({
      sourceId: string,
      sourceRank: optional(number),
      receivedIndex: number,
      addedToSourceAt: optional(number),
      ownRating: optional(is(isOwnRating)),
      ownRatedAt: optional(number),
      liked: optional(is((v) => v === true)),
      userTags: optional(array(string)),
    }),
  ),
  originalSourceId: optional(string),
  ownPileId: optional(string),
});

/** An Item has text or a Target URL, exactly one of the two. */
const item: Check = (value, path) => {
  itemFields(value, path);
  const { text, targetUrl } = value as Record<string, unknown>;
  if ((text === undefined) === (targetUrl === undefined)) fail(path);
};

const stringValues: Check = (value, path) => {
  if (!isObject(value)) fail(path);
  for (const [key, entry] of Object.entries(value))
    string(entry, `${path}.${key}`);
};

const source = object<Source>({
  ...entity,
  kind: oneOf(...sourceKinds),
  name: string,
  config: stringValues,
  type: oneOf(...itemTypes, "mixed"),
  useSharedMetadata: boolean,
  includePrices: boolean,
  autoRefresh: boolean,
  lastRefreshedAt: nullable(number),
  lastError: optional(string),
  itemIds: ids,
});

const ownPile = object<OwnPile>({
  ...entity,
  name: string,
  type: optional(oneOf(...itemTypes)),
  useSharedMetadata: optional(is((v) => v === true)),
});

const pileSort = object<NonNullable<Sort>>({
  field: oneOf("title"),
  direction: oneOf("asc", "desc"),
});

const state = object<State>({
  boards: records(board),
  lists: records(list),
  cards: records(card),
  items: records(item),
  sources: records(source),
  piles: records(ownPile),
  settings: object<Settings>({
    theme: oneOf(...themes),
    pilesPanelOpen: boolean,
    pilesPanelWidth: optional(number),
    openPileId: nullable(string),
    activeBoardId: nullable(string),
    boardOrder: ids,
    pilesPanelOrder: ids,
    pileSorts: (value, path) => {
      if (!isObject(value)) fail(path);
      for (const [id, sort] of Object.entries(value))
        pileSort(sort, `${path}.${id}`);
    },
    pileFilters: (value, path) => {
      if (!isObject(value)) fail(path);
      for (const [id, filter] of Object.entries(value))
        activeFilter(filter, `${path}.${id}`);
    },
    pileColors: (value, path) => {
      if (!isObject(value)) fail(path);
      for (const [id, color] of Object.entries(value))
        is(isCardColor)(color, `${path}.${id}`);
    },
    defaultPileId: optional(string),
    storeCountry: optional(is(isCountryCode)),
    preferredCurrencies: optional((value, path) => {
      if (!Array.isArray(value) || new Set(value).size !== value.length)
        fail(path);
      array(is(isKnownCurrency))(value, path);
    }),
    typeMappings: (value, path) => {
      if (!isObject(value)) fail(path);
      const itemType = oneOf(...itemTypes);
      for (const [pageType, type] of Object.entries(value))
        itemType(type, `${path}.${pageType}`);
    },
  }),
});

/**
 * The links between records that the operations rely on: every Board is in `boardOrder`, every List in
 * exactly one Column of its Board, no Column empty and no two with one id, every Card on its List exactly
 * once, and every Item referred to exists. An Item may have several Cards on a Board (§3.4).
 */
function checkReferences(state: State): void {
  const { boards, lists, cards, items, sources, settings } = state;
  const get = <T>(
    map: Readonly<Record<string, T>>,
    id: string,
    path: string,
  ) => (Object.hasOwn(map, id) ? map[id]! : fail(path));
  /** Every record of `map` is listed once, and nothing else is. */
  const once = (listed: string[], map: object, path: string) => {
    if (
      new Set(listed).size !== listed.length ||
      listed.length !== Object.keys(map).length
    )
      fail(path);
  };

  const { boardOrder, activeBoardId } = settings;
  for (const id of boardOrder) get(boards, id, "data.settings.boardOrder");
  once([...boardOrder], boards, "data.settings.boardOrder");
  if (activeBoardId !== null)
    get(boards, activeBoardId, "data.settings.activeBoardId");

  const listed: string[] = [];
  const placed: string[] = [];
  const columnIds = new Set<string>();
  for (const board of Object.values(boards)) {
    board.columns.forEach((column, index) => {
      const path = `data.boards.${board.id}.columns[${index}]`;
      if (column.listIds.length === 0 || columnIds.has(column.id)) fail(path);
      columnIds.add(column.id);
    });
    for (const listId of boardListIds(board)) {
      const path = `data.boards.${board.id}.columns`;
      const list = get(lists, listId, path);
      if (list.boardId !== board.id) fail(path);
      listed.push(listId);
      for (const cardId of list.cardIds) {
        const path = `data.lists.${listId}.cardIds`;
        const card = get(cards, cardId, path);
        if (card.listId !== listId) fail(path);
        get(items, card.itemId, `data.cards.${cardId}.itemId`);
        placed.push(cardId);
      }
    }
  }
  once(listed, lists, "data.lists");
  once(placed, cards, "data.cards");

  for (const source of Object.values(sources))
    for (const id of source.itemIds)
      get(items, id, `data.sources.${source.id}.itemIds`);
}
