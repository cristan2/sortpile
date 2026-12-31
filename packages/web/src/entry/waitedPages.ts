import {
  itemTitle,
  type AddPageOperation,
  type PageOutcome,
  type State,
} from "@sortpile/core";
import { countOf, displayName } from "../names.ts";

/** A page that was handed over, and what became of it. */
export interface WaitedPage {
  readonly op: AddPageOperation;
  readonly outcome: PageOutcome;
}

/**
 * What the app says of pages that waited and didn't go where they were meant to (§18.8), in one message:
 * those already on their Board, those whose List or Board can't take them, and what the user typed that was
 * lost by it. Undefined when every page went as asked.
 */
export function waitedPagesText(
  state: State,
  pages: readonly WaitedPage[],
): string | undefined {
  const placed = pages.filter(
    ({ outcome }) => outcome.kind === "already-placed",
  );
  const refused = pages.filter(
    ({ outcome }) =>
      outcome.kind === "my-pile" && outcome.refused !== undefined,
  );
  const lost = [...placed, ...refused].filter(losesWhatWasTyped).length;
  const sentences = [
    placed.length === 1 ? placedText(state, placed[0]!) : undefined,
    placed.length > 1
      ? `${countOf(placed.length, "saved page")} were already on their Boards.`
      : undefined,
    refused.length === 1 ? refusedText(state, refused[0]!) : undefined,
    refused.length > 1
      ? `${countOf(refused.length, "saved page")} went to My pile only, because their Lists or Boards are gone or locked.`
      : undefined,
    lost > 0
      ? placed.length + refused.length === 1
        ? "What you typed for it was not kept."
        : `What you typed for ${lost} of them was not kept.`
      : undefined,
  ].filter((sentence) => sentence !== undefined);
  return sentences.length === 0 ? undefined : sentences.join(" ");
}

function placedText(state: State, { op, outcome }: WaitedPage): string {
  const list =
    outcome.kind === "already-placed" ? state.lists[outcome.listId] : undefined;
  const board = list && state.boards[list.boardId];
  const title = titleOf(state, { op, outcome });
  return list === undefined || board === undefined
    ? `${title} was already on its Board.`
    : `${title} was already on ${displayName(board.name)}, in ${displayName(list.title)}.`;
}

function refusedText(state: State, page: WaitedPage): string {
  const { outcome } = page;
  const why =
    outcome.kind === "my-pile" && outcome.refused === "locked"
      ? "its Board is locked"
      : "its List or Board is gone";
  return `${titleOf(state, page)} went to My pile only, because ${why}.`;
}

function titleOf(state: State, { op, outcome }: WaitedPage): string {
  const itemId =
    outcome.kind === "repeated"
      ? op.id
      : (outcome.item?.itemId ??
        (outcome.kind === "already-placed"
          ? state.cards[outcome.cardId]?.itemId
          : undefined));
  const item = itemId === undefined ? undefined : state.items[itemId];
  return item === undefined ? op.targetUrl : itemTitle(item);
}

/** Its note, as no Card was made, or everything typed when My pile doesn't have the page either (§18.6). */
function losesWhatWasTyped({ op, outcome }: WaitedPage): boolean {
  if (op.note !== undefined && op.note.trim() !== "") return true;
  return (
    outcome.kind === "already-placed" &&
    outcome.item === undefined &&
    [op.type, op.manualPreview, op.manualPrice, op.userTags?.[0]].some(
      (typed) => typed !== undefined,
    )
  );
}
