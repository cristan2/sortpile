import { isCardColor, type CardColor } from "../model/card-color.ts";
import type { Context } from "../model/ids.ts";
import { sameFilter, storedFilter } from "../filter/filter.ts";
import {
  handAddedMetadataMode,
  isBookQuery,
  typeOfUrl,
} from "../model/catalog.ts";
import { duplicateKeys, duplicatesIndex } from "../model/duplicates.ts";
import { isUrl, parseLines } from "../model/item.ts";
import { mergeTags } from "../model/tags.ts";
import { itemsToPlace, placedItemIds } from "../model/placement.ts";
import { collections, type State } from "../model/state.ts";
import { boardListIds, columnOfList } from "../model/columns.ts";
import { defaultPileId, pileIdsInOrder } from "../model/pile-order.ts";
import {
  MY_PILE_ID,
  type Board,
  type Card,
  type Column,
  type Id,
  type Item,
  type ItemContent,
  type List,
  type OwnPile,
  type Settings,
  type Source,
} from "../model/types.ts";
import { OperationError } from "./errors.ts";
import {
  cardOnBoard,
  checkName,
  clampIndex,
  forgetPile,
  insertAt,
  moveTo,
  omit,
  removeCard,
  removeItems,
  removeItemsInNoPile,
  requireOwnPile,
  requirePile,
  withDefaultPile,
  withHiddenPiles,
  withoutOwnPile,
  without,
} from "./helpers.ts";
import { checkLockedBoards } from "./locked.ts";
import type {
  AddPageOperation,
  CardMove,
  MoveListOperation,
  Operation,
  PileOptions,
  RestoreOperation,
  RestorePatch,
  SourceOptions,
} from "./operation.ts";
import {
  defaultIncludePrices,
  offersIncludePrices,
  ownPileOptions,
  withCustomMetadataUrl,
  withImportedOptions,
  withManualCompletionTime,
  withManualPrice,
  withManualPreview,
  withMetadataMode,
  withType,
} from "./itemOptions.ts";
import {
  applyImportOptions,
  deleteSource,
  refreshSource,
  topUpSource,
} from "./sources.ts";
import { pageOutcome, pileOfPage, withPage } from "./pages.ts";
import { isEmptyPatch, Transaction } from "./transaction.ts";

export interface ApplyResult {
  /** The new state. The given state is never mutated. */
  readonly state: State;
  /** Applying it to `state` gives back the given state (§9.1). */
  readonly inverse: RestoreOperation;
  /**
   * The ids of the records the operation created, in order: new Boards, Lists, Columns, Sources, Items,
   * then Cards. A Column is part of its Board's record, but its id is returned like a record's.
   */
  readonly createdIds: readonly Id[];
  /** False when the operation changed nothing (e.g. a Card dropped where it was), so undo can skip it. */
  readonly changed: boolean;
}

/**
 * The one way to change user data (§9.1). Throws an `OperationError`, and changes nothing,
 * when the operation is impossible.
 */
export function apply(state: State, op: Operation, ctx: Context): ApplyResult {
  const tx = new Transaction(state, ctx);
  const createdIds: Id[] = [];
  run(tx, op, createdIds);
  const { state: next, inverse } = tx.finish();
  // Undo and redo need no check: locking is in the history too, so they unlock a Board before they reach
  // the changes made before it was locked.
  if (op.kind !== "restore") checkLockedBoards(state, next, inverse.patch);
  return {
    state: next,
    inverse,
    createdIds,
    changed: !isEmptyPatch(inverse.patch),
  };
}

function run(tx: Transaction, op: Operation, created: Id[]): void {
  const now = tx.now;
  switch (op.kind) {
    case "createBoard": {
      checkName(op.name, "A Board name");
      const id = tx.newId("boards");
      tx.put("boards", {
        id,
        createdAt: now,
        updatedAt: now,
        name: op.name,
        columns: [],
        compact: false,
        showPrices: true,
        filter: null,
        sort: null,
      });
      tx.setSettings({
        boardOrder: [...tx.settings.boardOrder, id],
        activeBoardId: tx.settings.activeBoardId ?? id,
      });
      created.push(id);
      return;
    }
    case "renameBoard": {
      checkName(op.name, "A Board name");
      tx.update("boards", {
        ...tx.require("boards", op.boardId),
        name: op.name,
      });
      return;
    }
    case "deleteBoard": {
      const board = tx.require("boards", op.boardId);
      for (const listId of boardListIds(board))
        deleteList(tx, tx.require("lists", listId));
      tx.remove("boards", board.id);
      const boardOrder = without(tx.settings.boardOrder, board.id);
      const activeBoardId =
        tx.settings.activeBoardId === board.id
          ? (boardOrder[0] ?? null)
          : tx.settings.activeBoardId;
      tx.setSettings({ boardOrder, activeBoardId });
      return;
    }
    case "setBoardCompact": {
      const board = tx.require("boards", op.boardId);
      tx.update("boards", {
        ...(op.compact ? omit(board, "simple") : board),
        compact: op.compact,
      });
      return;
    }
    case "setBoardSimple": {
      const board = tx.require("boards", op.boardId);
      tx.update(
        "boards",
        op.simple
          ? { ...board, compact: false, simple: true }
          : omit(board, "simple"),
      );
      return;
    }
    case "setBoardShowPrices": {
      tx.update("boards", {
        ...tx.require("boards", op.boardId),
        showPrices: op.showPrices,
      });
      return;
    }
    case "setBoardLocked": {
      const rest = omit(tx.require("boards", op.boardId), "locked");
      tx.update("boards", op.locked ? { ...rest, locked: true } : rest);
      return;
    }
    case "setBoardHiddenPiles": {
      const board = tx.require("boards", op.boardId);
      for (const id of op.pileIds) requirePile(tx, id);
      tx.update("boards", withHiddenPiles(board, op.pileIds));
      return;
    }
    case "setBoardDefaultPile": {
      const board = tx.require("boards", op.boardId);
      if (op.pileId !== null) requireOwnPile(tx, op.pileId);
      tx.update("boards", withDefaultPile(board, op.pileId));
      return;
    }
    case "setBoardColor": {
      checkColor(op.color, "A Board colour");
      const rest = omit(tx.require("boards", op.boardId), "color");
      tx.update(
        "boards",
        op.color === null ? rest : { ...rest, color: op.color },
      );
      return;
    }
    case "setBoardFilter": {
      const board = tx.require("boards", op.boardId);
      if (sameFilter(board.filter, op.filter)) return;
      tx.update("boards", { ...board, filter: storedFilter(op.filter) });
      return;
    }
    case "reorderBoards": {
      tx.require("boards", op.boardId);
      tx.setSettings({
        boardOrder: moveTo(tx.settings.boardOrder, op.boardId, op.toIndex),
      });
      return;
    }
    case "reorderPiles": {
      requirePile(tx, op.pileId);
      const order = pileIdsInOrder({
        sources: tx.records("sources"),
        piles: tx.records("piles"),
        settings: tx.settings,
      });
      const pilesPanelOrder = moveTo(order, op.pileId, op.toIndex);
      // The Pile is where it was: an order not stored yet stays so, since nothing changed.
      if (pilesPanelOrder.indexOf(op.pileId) === order.indexOf(op.pileId))
        return;
      tx.setSettings({ pilesPanelOrder });
      return;
    }
    case "setPileColor": {
      checkColor(op.color, "A Pile colour");
      requirePile(tx, op.pileId);
      const { pileColors } = tx.settings;
      if (op.color === (pileColors[op.pileId] ?? null)) return;
      const rest = omit(pileColors, op.pileId);
      tx.setSettings({
        pileColors:
          op.color === null ? rest : { ...rest, [op.pileId]: op.color },
      });
      return;
    }
    case "setDefaultPile": {
      requireOwnPile(tx, op.pileId);
      // My pile is the main default until another is chosen.
      if (op.pileId === (tx.settings.defaultPileId ?? MY_PILE_ID)) return;
      tx.setSettings({ defaultPileId: op.pileId });
      return;
    }
    case "createPile": {
      checkName(op.name, "A Pile name");
      const id = tx.newId("piles");
      const pile = { id, createdAt: now, updatedAt: now, name: op.name };
      tx.put("piles", withPileOptions(pile, op.options ?? {}));
      created.push(id);
      return;
    }
    case "renamePile": {
      checkName(op.name, "A Pile name");
      tx.update("piles", { ...tx.require("piles", op.pileId), name: op.name });
      return;
    }
    case "setPileOptions": {
      const pile = tx.require("piles", op.pileId);
      tx.update("piles", withPileOptions(pile, op.options));
      return;
    }
    case "applyPileOptions": {
      const pile = tx.require("piles", op.pileId);
      for (const item of tx.all("items"))
        if (item.ownPileId === pile.id)
          tx.update(
            "items",
            withImportedOptions(item, ownPileOptions(pile, item)),
          );
      return;
    }
    case "deletePile": {
      deletePile(tx, tx.require("piles", op.pileId).id, op.keepItems);
      return;
    }
    case "addList": {
      addList(tx, op.boardId, op.title, created);
      return;
    }
    case "renameList": {
      checkName(op.title, "A List title");
      tx.update("lists", {
        ...tx.require("lists", op.listId),
        title: op.title,
      });
      return;
    }
    case "setListColor": {
      checkColor(op.color, "A List colour");
      const rest = omit(tx.require("lists", op.listId), "color");
      tx.update(
        "lists",
        op.color === null ? rest : { ...rest, color: op.color },
      );
      return;
    }
    case "deleteList": {
      const list = tx.require("lists", op.listId);
      const board = tx.require("boards", list.boardId);
      tx.update("boards", {
        ...board,
        columns: withoutList(board.columns, list.id),
      });
      const itemIds = new Set(
        list.cardIds.map((id) => tx.require("cards", id).itemId),
      );
      deleteList(tx, list);
      if (!op.keepItems) removeItems(tx, itemIds);
      return;
    }
    case "moveColumn": {
      const { board, column } = findColumn(tx, op.columnId);
      tx.update("boards", {
        ...board,
        columns: moveColumnTo(board.columns, column, op.toIndex),
      });
      return;
    }
    case "moveList": {
      moveList(tx, op, created);
      return;
    }
    case "moveListToBoard": {
      moveListToBoard(tx, op.listId, op.toBoardId, created);
      return;
    }
    case "addItemsFromLines": {
      const list =
        op.listId === undefined ? undefined : tx.require("lists", op.listId);
      const {
        pileId = defaultPileId(
          { piles: tx.records("piles"), settings: tx.settings },
          list && tx.require("boards", list.boardId),
        ),
      } = op;
      requireOwnPile(tx, pileId);
      const pile = tx.get("piles", pileId);
      const contents = parseLines(op.text);
      // Sorted, so that the ids of one operation, which share a `createdAt`, keep the lines' order:
      // an Own pile lists Items by `createdAt`, then id. Plain string order, as `piles.ts` compares them.
      const itemIds = contents.map(() => tx.newId("items")).sort();
      // Before the new Items go in, so that the Duplicates index of the State's own Items is reused.
      const placed =
        list === undefined ? undefined : placedKeys(tx, list.boardId);
      contents.forEach((content, index) => {
        const item = newItem(itemIds[index] as Id, now, content, pileId);
        tx.put(
          "items",
          withImportedOptions(item, ownPileOptions(pile, content)),
        );
      });
      created.push(...itemIds);
      if (list === undefined || placed === undefined) return;
      const cardIds = itemIds.flatMap((itemId) => {
        const keys = duplicateKeys(tx.require("items", itemId));
        if (keys.some((key) => placed.has(key))) return [];
        for (const key of keys) placed.add(key);
        return [newCard(tx, list.id, itemId)];
      });
      if (cardIds.length === 0) return;
      tx.update("lists", {
        ...list,
        cardIds: insertAt(list.cardIds, op.index, ...cardIds),
      });
      created.push(...cardIds);
      return;
    }
    case "addPage": {
      addPage(tx, op, created);
      return;
    }
    case "moveItemsToPile": {
      requireOwnPile(tx, op.pileId);
      for (const itemId of op.itemIds) {
        const item = tx.require("items", itemId);
        if (item.ownPileId === undefined)
          throw new OperationError(
            "invalid",
            "Only an Item of an Own pile can move to another.",
          );
        tx.update("items", { ...item, ownPileId: op.pileId });
      }
      return;
    }
    case "placeItem": {
      tx.require("items", op.itemId);
      const list = tx.require("lists", op.listId);
      const existing = cardOnBoard(tx, list.boardId, op.itemId);
      if (existing !== undefined) {
        moveCard(tx, existing, list, op.index);
        return;
      }
      const id = newCard(tx, list.id, op.itemId);
      tx.update("lists", {
        ...list,
        cardIds: insertAt(list.cardIds, op.index, id),
      });
      created.push(id);
      return;
    }
    case "placeItems": {
      placeItems(tx, tx.require("lists", op.listId), op.itemIds, created);
      return;
    }
    case "placeItemsInNewList": {
      const list = addList(tx, op.boardId, op.title, created);
      placeItems(tx, list, op.itemIds, created);
      return;
    }
    case "moveCard": {
      const card = tx.require("cards", op.cardId);
      const toList = tx.require("lists", op.toListId);
      if (toList.boardId !== tx.require("lists", card.listId).boardId) {
        throw new OperationError(
          "other-board",
          "A Card can only move to a List of its own Board.",
        );
      }
      moveCard(tx, card, toList, op.toIndex);
      return;
    }
    case "moveCardToNewList": {
      const card = tx.require("cards", op.cardId);
      const { boardId } = tx.require("lists", card.listId);
      const list = addList(tx, boardId, op.title, created);
      moveCard(tx, card, list, 0);
      return;
    }
    case "moveCards": {
      moveCards(tx, op.moves);
      return;
    }
    case "deleteCard": {
      removeCard(tx, tx.require("cards", op.cardId));
      return;
    }
    case "editCard": {
      tx.update(
        "cards",
        editCard(
          tx.require("cards", op.cardId),
          op.titleOverride,
          op.note,
          op.color,
          op.checked,
        ),
      );
      return;
    }
    case "editItem": {
      const item = tx.require("items", op.itemId);
      if (op.text !== undefined && op.targetUrl !== undefined) {
        throw new OperationError(
          "invalid",
          "An Item has text or a Target URL, not both.",
        );
      }
      let content: ItemContent | undefined;
      if (op.text !== undefined) content = { text: op.text };
      else if (op.targetUrl !== undefined) {
        if (!isUrl(op.targetUrl)) {
          throw new OperationError(
            "invalid",
            "A Target URL starts with http:// or https://.",
          );
        }
        content = { targetUrl: op.targetUrl };
      }
      let next =
        content === undefined
          ? item
          : withContent(
              item,
              content,
              item.ownPileId === undefined
                ? undefined
                : tx.get("piles", item.ownPileId),
            );
      if (op.type !== undefined) next = withType(next, op.type ?? undefined);
      if (op.customMetadataUrl !== undefined)
        next = withCustomMetadataUrl(next, op.customMetadataUrl);
      if (op.metadataMode !== undefined)
        next = withMetadataMode(next, op.metadataMode);
      if (op.manualPreview !== undefined)
        next = withManualPreview(next, op.manualPreview ?? undefined);
      if (op.manualPrice !== undefined)
        next = withManualPrice(next, op.manualPrice ?? undefined, now);
      if (op.manualCompletionTime !== undefined)
        next = withManualCompletionTime(
          next,
          op.manualCompletionTime ?? undefined,
        );
      if (op.userTags !== undefined)
        next = { ...next, userTags: mergeTags(op.userTags) };
      tx.update("items", next);
      return;
    }
    case "deleteItem": {
      removeItems(tx, new Set([op.itemId]));
      return;
    }
    case "addSource": {
      checkName(op.source.name, "A Source name");
      const id = tx.newId("sources");
      const { source: fields } = op;
      checkIncludePrices(fields.kind, fields.includePrices);
      const source: Source = {
        id,
        createdAt: now,
        updatedAt: now,
        kind: fields.kind,
        name: fields.name,
        config: fields.config,
        type: fields.type ?? "mixed",
        useSharedMetadata: fields.useSharedMetadata ?? false,
        includePrices:
          fields.includePrices ?? defaultIncludePrices(fields.kind),
        autoRefresh: fields.autoRefresh ?? false,
        lastRefreshedAt: null,
        itemIds: [],
      };
      tx.put("sources", source);
      created.push(id, ...refreshSource(tx, source, op.rows));
      return;
    }
    case "refreshSource": {
      created.push(
        ...refreshSource(tx, tx.require("sources", op.sourceId), op.rows),
      );
      return;
    }
    case "topUpSource": {
      created.push(
        ...topUpSource(tx, tx.require("sources", op.sourceId), op.rows),
      );
      return;
    }
    case "renameSource": {
      checkName(op.name, "A Source name");
      tx.update("sources", {
        ...tx.require("sources", op.sourceId),
        name: op.name,
      });
      return;
    }
    case "setSourceOptions": {
      tx.update(
        "sources",
        withOptions(tx.require("sources", op.sourceId), op.options),
      );
      return;
    }
    case "applyImportOptions": {
      applyImportOptions(tx, tx.require("sources", op.sourceId));
      return;
    }
    case "deleteSource": {
      deleteSource(tx, tx.require("sources", op.sourceId), op.keepCards);
      return;
    }
    case "batch": {
      for (const part of op.operations) {
        if (part.kind === "batch" || part.kind === "restore") {
          throw new OperationError(
            "invalid",
            `A batch can't hold a ${part.kind}.`,
          );
        }
        run(tx, part, created);
      }
      return;
    }
    case "restore": {
      restore(tx, op.patch);
      return;
    }
  }
}

/** The `deletePile` operation (§4.9). */
function deletePile(tx: Transaction, pileId: Id, keepItems: boolean): void {
  const items = tx.all("items").filter((item) => item.ownPileId === pileId);
  for (const item of items)
    tx.update(
      "items",
      keepItems ? { ...item, ownPileId: MY_PILE_ID } : withoutOwnPile(item),
    );
  removeItemsInNoPile(
    tx,
    items.map((item) => item.id),
  );
  tx.remove("piles", pileId);
  forgetPile(tx, pileId);
}

/** The `addList` operation: returns the new List. */
function addList(
  tx: Transaction,
  boardId: Id,
  title: string,
  created: Id[],
): List {
  checkName(title, "A List title");
  const board = tx.require("boards", boardId);
  const list: List = {
    id: tx.newId("lists"),
    createdAt: tx.now,
    updatedAt: tx.now,
    boardId: board.id,
    title,
    cardIds: [],
    filter: null,
    sort: null,
  };
  tx.put("lists", list);
  const columnId = newColumnId(tx);
  tx.update("boards", {
    ...board,
    columns: [...board.columns, { id: columnId, listIds: [list.id] }],
  });
  created.push(list.id, columnId);
  return list;
}

/** Adds the Cards of a `placeItems` operation, or of one on a new List. */
function placeItems(
  tx: Transaction,
  list: List,
  ids: readonly Id[],
  created: Id[],
): void {
  for (const itemId of ids) tx.require("items", itemId);
  // Once for the whole operation: a Pile can bring thousands of Items.
  const state = tx.snapshot();
  const board = tx.require("boards", list.boardId);
  const { itemIds } = itemsToPlace(
    state.items,
    placedItemIds(state, board),
    ids,
  );
  if (itemIds.length === 0) return;
  const cardIds = itemIds.map((itemId) => newCard(tx, list.id, itemId));
  // `concat` and a loop, as a spread of thousands of arguments can overflow the stack.
  tx.update("lists", { ...list, cardIds: list.cardIds.concat(cardIds) });
  for (const cardId of cardIds) created.push(cardId);
}

/** The `addPage` operation (§18.3, §18.4, §18.6), which does what `pageOutcome` says. */
function addPage(tx: Transaction, op: AddPageOperation, created: Id[]): void {
  const targetUrl = op.targetUrl.trim();
  if (!isUrl(targetUrl)) {
    throw new OperationError(
      "invalid",
      "A Target URL starts with http:// or https://.",
    );
  }
  const state = tx.snapshot();
  const outcome = pageOutcome(state, op);
  if (outcome.kind === "repeated") return;
  if (outcome.item !== undefined) {
    const { itemId, change } = outcome.item;
    const { typeMappings } = tx.settings;
    if (change === "added") {
      const content = { targetUrl };
      const pileId = pileOfPage(state, op);
      const { type, metadataMode } = ownPileOptions(
        tx.get("piles", pileId),
        content,
      );
      const item = withPage(
        { ...newItem(itemId, tx.now, content, pileId), metadataMode },
        op,
        tx.now,
        typeMappings,
      );
      // The Pile's Type comes after what the page says it is, and leaves no "Type?" to ask (§5.5.3).
      tx.put(
        "items",
        item.type === undefined && type !== undefined
          ? withType(omit(item, "pageType") as Item, type)
          : item,
      );
      created.push(itemId);
    } else if (change === "updated") {
      const item = tx.require("items", itemId);
      tx.update("items", withPage(item, op, tx.now, typeMappings));
    }
  }
  let list: List;
  switch (outcome.kind) {
    case "already-placed":
    case "my-pile":
      return;
    case "list":
      list = tx.require("lists", outcome.listId);
      break;
    case "new-list":
      list = addList(tx, outcome.boardId, outcome.title, created);
  }
  const note =
    op.note === undefined || op.note.trim() === "" ? {} : { note: op.note };
  const cardId = newCard(tx, list.id, outcome.item.itemId, note);
  tx.update("lists", { ...list, cardIds: [...list.cardIds, cardId] });
  created.push(cardId);
}

function newItem(
  id: Id,
  now: number,
  content: ItemContent,
  ownPileId: Id,
): Item {
  return {
    id,
    createdAt: now,
    updatedAt: now,
    metadataMode: "target",
    providerTags: [],
    userTags: [],
    origins: [],
    ownPileId,
    ...content,
  };
}

/** Makes a Card of an Item and returns its id. The caller puts it in the List's `cardIds`. */
function newCard(
  tx: Transaction,
  listId: Id,
  itemId: Id,
  fields: Pick<Card, "note"> = {},
): Id {
  const id = tx.newId("cards");
  tx.put("cards", {
    id,
    createdAt: tx.now,
    updatedAt: tx.now,
    listId,
    itemId,
    ...fields,
  });
  return id;
}

/** A new Column id, unique across every Board's Columns. */
function newColumnId(tx: Transaction): Id {
  const id = tx.ctx.newId();
  for (const board of tx.all("boards")) {
    if (board.columns.some((column) => column.id === id)) {
      throw new OperationError(
        "invalid",
        `The new Column id "${id}" is in use.`,
      );
    }
  }
  return id;
}

/** A Column and the Board holding it. Throws `unknown-id` when no Board does. */
function findColumn(
  tx: Transaction,
  columnId: Id,
): { board: Board; column: Column } {
  for (const board of tx.all("boards")) {
    const column = board.columns.find((c) => c.id === columnId);
    if (column !== undefined) return { board, column };
  }
  throw new OperationError("unknown-id", `No Column has id "${columnId}".`);
}

/** The Columns with one of them moved, Lists and id unchanged, to an index among the others. */
function moveColumnTo(
  columns: readonly Column[],
  column: Column,
  index: number,
): Column[] {
  return insertAt(
    columns.filter((c) => c !== column),
    index,
    column,
  );
}

/** The Columns without a List, and without its Column when that leaves it empty (§3.2). */
function withoutList(columns: readonly Column[], listId: Id): Column[] {
  return columns.flatMap((column) => {
    if (!column.listIds.includes(listId)) return [column];
    const listIds = without(column.listIds, listId);
    return listIds.length === 0 ? [] : [{ ...column, listIds }];
  });
}

/** The `moveList` operation (see `MoveListOperation`). */
function moveList(tx: Transaction, op: MoveListOperation, created: Id[]): void {
  const list = tx.require("lists", op.listId);
  const board = tx.require("boards", list.boardId);
  const from = columnOfList(board, list.id);
  if (from === undefined) {
    throw new OperationError(
      "invalid",
      `The List "${list.id}" is in no Column of its Board.`,
    );
  }
  if ("newColumnAt" in op) {
    if (from.listIds.length === 1) {
      // Alone in its Column: moving the Column keeps its id, and what this device keeps for it.
      tx.update("boards", {
        ...board,
        columns: moveColumnTo(board.columns, from, op.newColumnAt),
      });
      return;
    }
    const id = newColumnId(tx);
    tx.update("boards", {
      ...board,
      columns: insertAt(withoutList(board.columns, list.id), op.newColumnAt, {
        id,
        listIds: [list.id],
      }),
    });
    created.push(id);
    return;
  }
  // An unknown Column throws `unknown-id`; a Column of another Board, `other-board`.
  if (findColumn(tx, op.toColumnId).board.id !== board.id) {
    throw new OperationError(
      "other-board",
      "A List can only move to a Column of its own Board.",
    );
  }
  // Within its own Column, the List never leaves it, so its Column stays even when it is alone there.
  const rest =
    op.toColumnId === from.id
      ? board.columns.map((column) =>
          column === from
            ? { ...column, listIds: without(column.listIds, list.id) }
            : column,
        )
      : withoutList(board.columns, list.id);
  tx.update("boards", {
    ...board,
    columns: rest.map((column) =>
      column.id === op.toColumnId
        ? { ...column, listIds: insertAt(column.listIds, op.toIndex, list.id) }
        : column,
    ),
  });
}

/** The `moveListToBoard` operation. The Cards aren't touched: they hold their List's id, not their Board's. */
function moveListToBoard(
  tx: Transaction,
  listId: Id,
  toBoardId: Id,
  created: Id[],
): void {
  const list = tx.require("lists", listId);
  const from = tx.require("boards", list.boardId);
  const to = tx.require("boards", toBoardId);
  if (from.id === to.id) {
    throw new OperationError("invalid", "The List is on that Board already.");
  }
  const column = columnOfList(from, list.id);
  if (column === undefined) {
    throw new OperationError(
      "invalid",
      `The List "${list.id}" is in no Column of its Board.`,
    );
  }
  let moved = column;
  if (column.listIds.length > 1) {
    moved = { id: newColumnId(tx), listIds: [list.id] };
    created.push(moved.id);
  }
  tx.update("boards", {
    ...from,
    columns: withoutList(from.columns, list.id),
  });
  tx.update("boards", { ...to, columns: [...to.columns, moved] });
  tx.update("lists", { ...list, boardId: to.id });
}

/** Deletes a List's Cards and the List. The caller updates the Board. The Items stay, for the caller to delete if asked to (§3.2). */
function deleteList(tx: Transaction, list: List): void {
  for (const cardId of list.cardIds) tx.remove("cards", cardId);
  tx.remove("lists", list.id);
}

/**
 * The duplicate keys (`duplicateKeys`) of every Item Placed on a Board (§3.4): those of the Items with
 * a Card there and of all their Duplicates. A new Item holding one of them is Placed there too.
 */
function placedKeys(tx: Transaction, boardId: Id): Set<string> {
  const items = tx.records("items");
  const index = duplicatesIndex(items);
  const keys = new Set<string>();
  const done = new Set<Id>();
  for (const listId of boardListIds(tx.require("boards", boardId))) {
    for (const cardId of tx.require("lists", listId).cardIds) {
      const itemId = tx.require("cards", cardId).itemId;
      if (done.has(itemId)) continue;
      for (const id of index.withDuplicates(itemId)) {
        done.add(id);
        const item = items[id];
        if (item !== undefined)
          for (const key of duplicateKeys(item)) keys.add(key);
      }
    }
  }
  return keys;
}

/** The `moveCards` operation: every Card off its List first, then each in at its `toIndex`, ascending. */
function moveCards(tx: Transaction, moves: readonly CardMove[]): void {
  const seen = new Set<Id>();
  for (const move of moves) {
    const card = tx.require("cards", move.cardId);
    const toList = tx.require("lists", move.toListId);
    if (seen.has(card.id)) {
      throw new OperationError(
        "invalid",
        "A Card can move only once in one operation.",
      );
    }
    seen.add(card.id);
    if (toList.boardId !== tx.require("lists", card.listId).boardId) {
      throw new OperationError(
        "other-board",
        "A Card can only move to a List of its own Board.",
      );
    }
  }
  for (const move of moves) {
    const card = tx.require("cards", move.cardId);
    const from = tx.require("lists", card.listId);
    tx.update("lists", { ...from, cardIds: without(from.cardIds, card.id) });
  }
  const ascending = [...moves].sort((a, b) => a.toIndex - b.toIndex);
  for (const move of ascending) {
    const card = tx.require("cards", move.cardId);
    const toList = tx.require("lists", move.toListId);
    tx.update("lists", {
      ...toList,
      cardIds: insertAt(toList.cardIds, move.toIndex, card.id),
    });
    tx.update("cards", { ...card, listId: toList.id });
  }
}

/** Moves a Card to `toIndex` of a List of the same Board. */
function moveCard(
  tx: Transaction,
  card: Card,
  toList: List,
  toIndex: number,
): void {
  if (card.listId === toList.id) {
    tx.update("lists", {
      ...toList,
      cardIds: moveTo(toList.cardIds, card.id, toIndex),
    });
    return;
  }
  const fromList = tx.require("lists", card.listId);
  tx.update("lists", {
    ...fromList,
    cardIds: without(fromList.cardIds, card.id),
  });
  tx.update("lists", {
    ...toList,
    cardIds: insertAt(
      toList.cardIds,
      clampIndex(toIndex, toList.cardIds.length),
      card.id,
    ),
  });
  tx.update("cards", { ...card, listId: toList.id });
}

/** `what` names the colour in the message. */
function checkColor(color: CardColor | null, what: string): void {
  if (color !== null && !isCardColor(color)) {
    throw new OperationError(
      "invalid",
      `${what} is a preset's name or #rrggbb.`,
    );
  }
}

function editCard(
  card: Card,
  titleOverride: string | null | undefined,
  note: string | null | undefined,
  color: CardColor | null | undefined,
  checked: boolean | undefined,
): Card {
  if (color != null) checkColor(color, "A Card colour");
  const {
    titleOverride: oldTitle,
    note: oldNote,
    color: oldColor,
    checked: oldChecked,
    ...rest
  } = card;
  const nextTitle =
    titleOverride === undefined ? oldTitle : (titleOverride ?? undefined);
  const nextNote = note === undefined ? oldNote : (note ?? undefined);
  const nextColor = color === undefined ? oldColor : (color ?? undefined);
  return {
    ...rest,
    ...(nextTitle === undefined ? {} : { titleOverride: nextTitle }),
    ...(nextNote === undefined ? {} : { note: nextNote }),
    ...(nextColor === undefined ? {} : { color: nextColor }),
    ...((checked ?? oldChecked) ? { checked: true as const } : {}),
  };
}

/**
 * The Item with new content. When the content really changes, what was read from the old one goes:
 * the fetched preview, the catalog entry and its completion times (all belong to the old URL), and for a
 * Plain-text Item also the custom Metadata URL. So do the title and the ISBN or id a Source row gave a book,
 * which would name and look up the old one. What was typed by hand and the tags stay. `pile` is the Own pile
 * that holds it, if the user made that.
 */
function withContent(
  item: Item,
  content: ItemContent,
  pile: OwnPile | undefined,
): Item {
  if (item.text === content.text && item.targetUrl === content.targetUrl)
    return item;
  const shared = omit(
    item,
    "text",
    "targetUrl",
    "preview",
    "catalogEntry",
    "completionTimes",
    "customMetadataUrl",
    "rowTitle",
  );
  const kept = isBookQuery(item.catalogQuery)
    ? omit(shared, "catalogQuery")
    : shared;
  if (content.text !== undefined)
    return { ...kept, metadataMode: "target", text: content.text };
  // A Plain-text Item's first link is as one added to its Own pile by hand (§5.5.3). The Type the text took from
  // the Pile gives way to the link's, as it was only for want of one.
  if (item.text !== undefined) {
    const { type, metadataMode } = ownPileOptions(pile, content);
    const own = item.type === pile?.type ? undefined : item.type;
    return withType(
      { ...kept, metadataMode, targetUrl: content.targetUrl },
      own ?? type,
    );
  }
  // A URL Item keeps the custom Metadata URL the user typed; otherwise the mode is a new link's (§5.5.3).
  const custom = item.customMetadataUrl;
  const mode = handAddedMetadataMode(content.targetUrl);
  // Only a link shown by its catalog entry gives a Type: its entry is looked up by Type, and its page can't be
  // read to give one (§5.5.1).
  const type =
    item.type ??
    (mode === "catalog" ? typeOfUrl(content.targetUrl) : undefined);
  return {
    ...kept,
    ...(type === undefined ? {} : { type }),
    metadataMode:
      item.metadataMode === "custom" && custom !== undefined ? "custom" : mode,
    ...(custom === undefined ? {} : { customMetadataUrl: custom }),
    targetUrl: content.targetUrl,
  };
}

/** Refuses "Include prices" for a kind of Source that doesn't offer it (§5.7.5). */
function checkIncludePrices(
  kind: Source["kind"],
  includePrices: boolean | undefined,
): void {
  if (includePrices === true && !offersIncludePrices(kind)) {
    throw new OperationError(
      "invalid",
      "This kind of Source has no prices to include.",
    );
  }
}

/** The Own pile with its options changed, each left out at its default. */
function withPileOptions(
  pile: OwnPile,
  {
    type = pile.type ?? "mixed",
    useSharedMetadata = pile.useSharedMetadata === true,
  }: PileOptions,
): OwnPile {
  return {
    ...omit(pile, "type", "useSharedMetadata"),
    ...(type === "mixed" ? {} : { type }),
    ...(useSharedMetadata ? { useSharedMetadata } : {}),
  };
}

function withOptions(source: Source, options: SourceOptions): Source {
  const { config, type, useSharedMetadata, includePrices, autoRefresh } =
    options;
  checkIncludePrices(source.kind, includePrices);
  return {
    ...source,
    ...(config === undefined ? {} : { config }),
    ...(type === undefined ? {} : { type }),
    ...(useSharedMetadata === undefined ? {} : { useSharedMetadata }),
    ...(includePrices === undefined ? {} : { includePrices }),
    ...(autoRefresh === undefined ? {} : { autoRefresh }),
  };
}

/**
 * The Settings to put back. Of the Piles' sorts and filters, only those of the Sources and Own
 * piles that the patch brings back or removes: the user may have changed another Pile's since, which undo leaves alone.
 */
function restoredSettings(
  tx: Transaction,
  { settings = {}, sources = {}, piles = {} }: RestorePatch,
): Partial<Settings> {
  const ids = [...Object.keys(sources), ...Object.keys(piles)];
  const merge = <T>(
    current: Readonly<Record<Id, T>>,
    before: Readonly<Record<Id, T>>,
  ): Record<Id, T> => ({
    ...omit(current, ...ids),
    ...Object.fromEntries(
      Object.entries(before).filter(([id]) => ids.includes(id)),
    ),
  });
  const { pileSorts, pileFilters } = settings;
  return {
    ...settings,
    ...(pileSorts && { pileSorts: merge(tx.settings.pileSorts, pileSorts) }),
    ...(pileFilters && {
      pileFilters: merge(tx.settings.pileFilters, pileFilters),
    }),
  };
}

function restore(tx: Transaction, patch: RestorePatch): void {
  for (const collection of collections) {
    const records = patch[collection];
    if (records === undefined) continue;
    for (const [id, record] of Object.entries(records)) {
      // A record already as wanted is left alone, so a restore with nothing to do reports no change.
      if (tx.get(collection, id) === (record ?? undefined)) continue;
      if (record === null) tx.remove(collection, id);
      else tx.put(collection, record);
    }
  }
  if (patch.settings !== undefined) tx.setSettings(restoredSettings(tx, patch));
  // Switching Boards isn't an operation, so undo or redo can remove the Board opened since.
  const { activeBoardId, boardOrder } = tx.settings;
  if (activeBoardId !== null && tx.get("boards", activeBoardId) === undefined)
    tx.setSettings({ activeBoardId: boardOrder[0] ?? null });
}
