import { boardListIds } from "../model/columns.ts";
import { isOwnPile } from "../model/pile-order.ts";
import {
  MY_PILE_ID,
  type Board,
  type Card,
  type Id,
  type Item,
} from "../model/types.ts";
import { OperationError } from "./errors.ts";
import type { Transaction } from "./transaction.ts";

/** The longest Board name or List title (default), §3.5. */
export const MAX_NAME_LENGTH = 200;

export function checkName(name: string, what: string): void {
  if (name.length > MAX_NAME_LENGTH) {
    throw new OperationError(
      "name-too-long",
      `${what} is longer than ${MAX_NAME_LENGTH} characters.`,
    );
  }
}

/** An index clamped to `0..length`. A missing or non-finite index means the end. */
export function clampIndex(index: number | undefined, length: number): number {
  if (index === undefined || !Number.isFinite(index)) return length;
  return Math.min(Math.max(Math.trunc(index), 0), length);
}

export function without(ids: readonly Id[], id: Id): Id[] {
  return ids.filter((other) => other !== id);
}

export function insertAt<T = Id>(
  items: readonly T[],
  index: number | undefined,
  ...added: T[]
): T[] {
  const at = clampIndex(index, items.length);
  return [...items.slice(0, at), ...added, ...items.slice(at)];
}

/** Moves an id already in `ids` so that it ends up at `toIndex`. */
export function moveTo(ids: readonly Id[], id: Id, toIndex: number): Id[] {
  return insertAt(without(ids, id), toIndex, id);
}

/** The first Card an Item has on a Board, in reading order, if any. Only a List moved there gives it several (§3.4). */
export function cardOnBoard(
  tx: Transaction,
  boardId: Id,
  itemId: Id,
): Card | undefined {
  const board = tx.require("boards", boardId);
  for (const listId of boardListIds(board)) {
    for (const cardId of tx.require("lists", listId).cardIds) {
      const card = tx.require("cards", cardId);
      if (card.itemId === itemId) return card;
    }
  }
  return undefined;
}

/** Takes a Card off its List and deletes it. Its Item stays. */
export function removeCard(tx: Transaction, card: Card): void {
  const list = tx.require("lists", card.listId);
  tx.update("lists", { ...list, cardIds: without(list.cardIds, card.id) });
  tx.remove("cards", card.id);
}

/**
 * Deletes Items, their Cards on every Board, and their places in every Source's Pile.
 * One pass over the Cards, Lists and Sources however many Items go, so a refresh or a Source delete
 * that drops thousands of Items stays linear.
 */
export function removeItems(tx: Transaction, itemIds: ReadonlySet<Id>): void {
  if (itemIds.size === 0) return;
  for (const itemId of itemIds) tx.require("items", itemId);
  const cardIds = new Set<Id>();
  for (const card of tx.all("cards"))
    if (itemIds.has(card.itemId)) cardIds.add(card.id);
  if (cardIds.size > 0) {
    for (const list of tx.all("lists")) {
      if (list.cardIds.some((id) => cardIds.has(id))) {
        tx.update("lists", {
          ...list,
          cardIds: list.cardIds.filter((id) => !cardIds.has(id)),
        });
      }
    }
    for (const cardId of cardIds) tx.remove("cards", cardId);
  }
  for (const source of tx.all("sources")) {
    if (source.itemIds.some((id) => itemIds.has(id))) {
      tx.update("sources", {
        ...source,
        itemIds: source.itemIds.filter((id) => !itemIds.has(id)),
      });
    }
  }
  for (const itemId of itemIds) tx.remove("items", itemId);
}

/**
 * §2's last rule: of the given Items, those in no Pile (no origins, in no Own pile) are deleted, with
 * their Cards. Every operation that removes origins or takes Items out of an Own pile calls this once,
 * with all the Items it touched. Returns the ids deleted.
 */
export function removeItemsInNoPile(
  tx: Transaction,
  itemIds: Iterable<Id>,
): Set<Id> {
  const doomed = new Set<Id>();
  for (const itemId of itemIds) {
    const item = tx.require("items", itemId);
    if (item.ownPileId === undefined && item.origins.length === 0)
      doomed.add(itemId);
  }
  removeItems(tx, doomed);
  return doomed;
}

/** The Board with these Piles hidden and no others, kept in one order so that equal choices are equal data. */
export function withHiddenPiles(board: Board, pileIds: readonly Id[]): Board {
  const rest = omit(board, "hiddenPileIds");
  const hiddenPileIds = [...new Set(pileIds)].sort();
  return hiddenPileIds.length === 0 ? rest : { ...rest, hiddenPileIds };
}

/** The Board with this Own pile as its own default, or with none (§4.9). */
export function withDefaultPile(board: Board, pileId: Id | null): Board {
  const rest = omit(board, "defaultPileId");
  return pileId === null ? rest : { ...rest, defaultPileId: pileId };
}

/** Throws `unknown-id` unless the id names an Own pile: only those take Items by hand (§4.9). */
export function requireOwnPile(tx: Transaction, pileId: Id): void {
  if (!isOwnPile({ piles: tx.records("piles") }, pileId))
    tx.require("piles", pileId);
}

/** Throws `unknown-id` unless the id names a Pile, an Own pile or a Source's. */
export function requirePile(tx: Transaction, pileId: Id): void {
  if (tx.get("sources", pileId) === undefined) requireOwnPile(tx, pileId);
}

/** The Item in no Own pile. One that no Source delivers either must then be removed (`removeItemsInNoPile`). */
export function withoutOwnPile(item: Item): Item {
  // The cast is needed: `Omit` loses that an Item has either a text or a Target URL.
  return omit(item, "ownPileId") as Item;
}

/** Drops what Settings and the Boards keep by the id of a Pile that is deleted (§4.5, §4.9). */
export function forgetPile(tx: Transaction, pileId: Id): void {
  const { pileSorts, pileFilters, pileColors, pilesPanelOrder } = tx.settings;
  if (Object.hasOwn(pileSorts, pileId))
    tx.setSettings({ pileSorts: omit(pileSorts, pileId) });
  if (Object.hasOwn(pileFilters, pileId))
    tx.setSettings({ pileFilters: omit(pileFilters, pileId) });
  if (Object.hasOwn(pileColors, pileId))
    tx.setSettings({ pileColors: omit(pileColors, pileId) });
  tx.setSettings({ pilesPanelOrder: without(pilesPanelOrder, pileId) });
  if (tx.settings.defaultPileId === pileId)
    tx.setSettings({ defaultPileId: MY_PILE_ID });
  for (const board of tx.all("boards")) {
    const { hiddenPileIds = [], defaultPileId = null } = board;
    if (!hiddenPileIds.includes(pileId) && defaultPileId !== pileId) continue;
    const shown = withHiddenPiles(board, without(hiddenPileIds, pileId));
    tx.update(
      "boards",
      withDefaultPile(shown, defaultPileId === pileId ? null : defaultPileId),
    );
  }
}

/** A copy of an object without some of its keys. */
export function omit<T extends object, K extends keyof T>(
  value: T,
  ...keys: K[]
): Omit<T, K> {
  const copy: Partial<T> = { ...value };
  for (const key of keys) delete copy[key];
  return copy as Omit<T, K>;
}
