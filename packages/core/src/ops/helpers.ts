import type { Card, Id } from "../model/types.ts";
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

export function insertAt(
  ids: readonly Id[],
  index: number | undefined,
  ...added: Id[]
): Id[] {
  const at = clampIndex(index, ids.length);
  return [...ids.slice(0, at), ...added, ...ids.slice(at)];
}

/** Moves an id already in `ids` so that it ends up at `toIndex`. */
export function moveTo(ids: readonly Id[], id: Id, toIndex: number): Id[] {
  return insertAt(without(ids, id), toIndex, id);
}

/** The Card an Item has on a Board, if any (§3.4: at most one). */
export function cardOnBoard(
  tx: Transaction,
  boardId: Id,
  itemId: Id,
): Card | undefined {
  const board = tx.require("boards", boardId);
  for (const listId of board.listIds) {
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

/** Deletes an Item, its Cards on every Board, and its place in every Source's Pile. */
export function removeItem(tx: Transaction, itemId: Id): void {
  tx.require("items", itemId);
  for (const card of tx.all("cards"))
    if (card.itemId === itemId) removeCard(tx, card);
  for (const source of tx.all("sources")) {
    if (source.itemIds.includes(itemId)) {
      tx.update("sources", {
        ...source,
        itemIds: without(source.itemIds, itemId),
      });
    }
  }
  tx.remove("items", itemId);
}

/**
 * §2's last rule: an Item in no Pile (no origins, not in My pile) is deleted, with its Cards.
 * Every operation that removes origins or takes an Item out of My pile calls this.
 * Returns whether the Item was deleted.
 */
export function removeItemIfInNoPile(tx: Transaction, itemId: Id): boolean {
  const item = tx.require("items", itemId);
  if (item.inMyPile || item.origins.length > 0) return false;
  removeItem(tx, itemId);
  return true;
}
