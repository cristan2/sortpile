import {
  cardTitle,
  placingCard,
  type CardMove,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { displayName } from "../names.ts";

/**
 * What a List's add box asks after an add (§7.4) when some of its lines' new Items were Placed on the
 * Board already, through a Duplicate's Card, and so got no Card of their own.
 */
export interface AlreadyPlaced {
  /** The List whose add box it was. */
  readonly listId: Id;
  /** The add's new Items, or the picked one: once none is left (an undo took the add back), the question is gone too. */
  readonly itemIds: readonly Id[];
  /** One Card per line that has one, in line order: the line's new Card, or the Card that placed it. */
  readonly lineCardIds: readonly Id[];
  /** The Cards that placed some lines already, each once, in line order: what "Move it here" moves. */
  readonly placedCardIds: readonly Id[];
}

/**
 * The question an add to a List leaves (§7.4), from the ids `addItemsFromLines` created (its Items, then
 * its Cards), or undefined when every line got its own Card. A line placed by an earlier line of the
 * same add isn't asked about: that Card is where the line would have gone anyway.
 */
export function alreadyPlaced(
  state: State,
  listId: Id,
  createdIds: readonly Id[],
): AlreadyPlaced | undefined {
  const list = state.lists[listId];
  const board = list && state.boards[list.boardId];
  if (board === undefined) return undefined;
  const created = new Set(createdIds);
  const ownCard = new Map<Id, Id>();
  for (const id of createdIds) {
    const card = state.cards[id];
    if (card !== undefined) ownCard.set(card.itemId, card.id);
  }
  const itemIds: Id[] = [];
  const lineCardIds: Id[] = [];
  const placedCardIds: Id[] = [];
  for (const id of createdIds) {
    if (state.items[id] === undefined) continue;
    itemIds.push(id);
    const own = ownCard.get(id);
    if (own !== undefined) {
      lineCardIds.push(own);
      continue;
    }
    const placing = placingCard(state, board, id);
    if (placing === undefined || created.has(placing.id)) continue;
    if (placedCardIds.includes(placing.id)) continue;
    placedCardIds.push(placing.id);
    lineCardIds.push(placing.id);
  }
  return placedCardIds.length === 0
    ? undefined
    : { listId, itemIds, lineCardIds, placedCardIds };
}

/**
 * The same question for an Item picked from the add box's suggestions (§7.4), or undefined when it isn't
 * Placed on the List's Board and can get its Card.
 */
export function pickedPlaced(
  state: State,
  listId: Id,
  itemId: Id,
): AlreadyPlaced | undefined {
  const list = state.lists[listId];
  const placing =
    list && placingCard(state, state.boards[list.boardId], itemId);
  return placing === undefined
    ? undefined
    : {
        listId,
        itemIds: [itemId],
        lineCardIds: [placing.id],
        placedCardIds: [placing.id],
      };
}

/** The Cards that placed the lines and are still on the List's Board: not deleted, nor moved away with their List (§3.2). */
function placedCardsLeft(state: State, question: AlreadyPlaced): Id[] {
  const boardId = state.lists[question.listId]?.boardId;
  return question.placedCardIds.filter((id) => {
    const card = state.cards[id];
    const list = card && state.lists[card.listId];
    return list !== undefined && list.boardId === boardId;
  });
}

/**
 * Whether there is still something to ask: an undo that takes the add back ends the question, and so does
 * the loss of every Card it would move.
 */
export function stillAsked(state: State, question: AlreadyPlaced): boolean {
  return (
    question.itemIds.some((id) => state.items[id] !== undefined) &&
    placedCardsLeft(state, question).length > 0
  );
}

/**
 * The question's text: "Tiny Bookshop is already on this Board, in Wishlist." for one Card, "3 of these
 * are already on this Board" for several (§7.4).
 */
export function alreadyPlacedText(
  state: State,
  question: AlreadyPlaced,
): string {
  const count = question.placedCardIds.length;
  if (count > 1) return `${count} of these are already on this Board`;
  const card = state.cards[question.placedCardIds[0] ?? ""];
  const item = card && state.items[card.itemId];
  const list = card && state.lists[card.listId];
  if (card === undefined || item === undefined || list === undefined)
    return "This is already on this Board";
  return `${cardTitle(card, item)} is already on this Board, in ${displayName(list.title)}.`;
}

/**
 * "Move it here" (§7.4) as one operation, read from the state as it is now: each Card that placed a
 * line goes to where the line would have gone, among the add's own Cards in line order. A Card deleted
 * since, or gone to another Board with its List, is left out. Null when no such Card is left, the List is gone, or the add was undone.
 */
export function moveHereOperation(
  state: State,
  question: AlreadyPlaced,
): Operation | null {
  const list = state.lists[question.listId];
  if (list === undefined || !stillAsked(state, question)) return null;
  const moved = new Set(placedCardsLeft(state, question));
  // The add's own Cards still in the List; the lines' Cards go where the first of them is, or at the
  // end, where the add box adds, when none is left.
  const added = new Set(
    question.lineCardIds.filter(
      (id) => !moved.has(id) && list.cardIds.includes(id),
    ),
  );
  const block = question.lineCardIds.filter(
    (id) => moved.has(id) || added.has(id),
  );
  const rest = list.cardIds.filter((id) => !moved.has(id) && !added.has(id));
  const first = list.cardIds.findIndex((id) => added.has(id));
  const start =
    first === -1
      ? rest.length
      : list.cardIds.slice(0, first).filter((id) => !moved.has(id)).length;
  const order = [...rest.slice(0, start), ...block, ...rest.slice(start)];
  const moves: CardMove[] = block.map((cardId) => ({
    cardId,
    toListId: list.id,
    toIndex: order.indexOf(cardId),
  }));
  return { kind: "moveCards", moves };
}
