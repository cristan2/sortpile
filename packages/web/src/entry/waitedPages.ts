import {
  itemTitle,
  type AddPageOperation,
  type PageOutcome,
  type State,
} from "@sortpile/core";
import { countOf, displayName } from "../names.ts";

/** A page that was handed over, and what became of it. */
export interface HandledPage {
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
  pages: readonly HandledPage[],
): string | undefined {
  const placed = pages.filter(
    ({ outcome }) => outcome.kind === "already-placed",
  );
  const refused = pages.filter(
    ({ outcome }) =>
      outcome.kind === "my-pile" && outcome.refused !== undefined,
  );
  const missed = [...placed, ...refused];
  const losses = missed.map(lossOf);
  const allLost = losses.filter((loss) => loss === "all").length;
  const notesLost = losses.filter((loss) => loss === "note").length;
  const sentences = [
    placed.length === 1 ? placedText(state, placed[0]!) : undefined,
    placed.length > 1
      ? `${countOf(placed.length, "saved page")} were already on their Boards.`
      : undefined,
    refused.length === 1 ? refusedText(state, refused[0]!) : undefined,
    refused.length > 1
      ? `${countOf(refused.length, "saved page")} are in My pile but got no Card, because their Lists or Boards are gone or locked.`
      : undefined,
    allLost > 0
      ? missed.length === 1
        ? "What you typed for it was not kept."
        : `What you typed for ${allLost} of them was not kept.`
      : undefined,
    notesLost > 0
      ? missed.length === 1
        ? "Its note was not kept."
        : `${countOf(notesLost, "note")} ${notesLost === 1 ? "was" : "were"} not kept.`
      : undefined,
  ].filter((sentence) => sentence !== undefined);
  return sentences.length === 0 ? undefined : sentences.join(" ");
}

function placedText(state: State, { op, outcome }: HandledPage): string {
  const list =
    outcome.kind === "already-placed" ? state.lists[outcome.listId] : undefined;
  const board = list && state.boards[list.boardId];
  const title = titleOf(state, { op, outcome });
  return list === undefined || board === undefined
    ? `${title} was already on its Board.`
    : `${title} was already on ${displayName(board.name)}, in ${displayName(list.title)}.`;
}

function refusedText(state: State, page: HandledPage): string {
  const { outcome } = page;
  const why =
    outcome.kind === "my-pile" && outcome.refused === "locked"
      ? "its Board is locked"
      : "its List or Board is gone";
  return `${titleOf(state, page)} is in My pile but got no Card, because ${why}.`;
}

function titleOf(state: State, { op, outcome }: HandledPage): string {
  const itemId =
    outcome.kind === "already-placed"
      ? state.cards[outcome.cardId]?.itemId
      : outcome.kind === "repeated"
        ? op.id
        : outcome.item.itemId;
  const item = itemId === undefined ? undefined : state.items[itemId];
  return item === undefined ? op.targetUrl : itemTitle(item);
}

/**
 * What was lost of what the user typed for a page that got no Card: its note, or everything when My pile
 * doesn't have the page either (§18.6). Undefined for nothing.
 */
function lossOf({ op, outcome }: HandledPage): "note" | "all" | undefined {
  const note = op.note !== undefined && op.note.trim() !== "";
  if (outcome.kind !== "already-placed" || outcome.item !== undefined)
    return note ? "note" : undefined;
  const typed = [op.type, op.manualPreview, op.manualPrice, op.userTags?.[0]];
  return note || typed.some((value) => value !== undefined) ? "all" : undefined;
}
