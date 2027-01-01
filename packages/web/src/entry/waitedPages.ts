import {
  itemTitle,
  MY_PILE_ID,
  type AddPageOperation,
  type Item,
  type PageOutcome,
  type State,
} from "@sortpile/core";
import { countOf, displayName } from "../names.ts";
import { pileName } from "../state/piles.ts";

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
      ? `${countOf(refused.length, "saved page")} are in ${pilesText(state, refused)} but got no Card, because their Lists or Boards are gone or locked.`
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
  return `${titleOf(state, page)} is in ${pilesText(state, [page])} but got no Card, because ${why}.`;
}

/** The Own pile that holds the pages' Items, by name, or "your Piles" for several. */
function pilesText(state: State, pages: readonly HandledPage[]): string {
  const names = new Set(
    pages.map((page) =>
      displayName(
        pileName(state, itemOf(state, page)?.ownPileId ?? MY_PILE_ID),
      ),
    ),
  );
  return names.size === 1 ? [...names][0]! : "your Piles";
}

function titleOf(state: State, page: HandledPage): string {
  const item = itemOf(state, page);
  return item === undefined ? page.op.targetUrl : itemTitle(item);
}

function itemOf(state: State, { op, outcome }: HandledPage): Item | undefined {
  const itemId =
    outcome.kind === "already-placed"
      ? state.cards[outcome.cardId]?.itemId
      : outcome.kind === "repeated"
        ? op.id
        : outcome.item.itemId;
  return itemId === undefined ? undefined : state.items[itemId];
}

/**
 * What was lost of what the user typed for a page that got no Card: its note, or everything when no Own
 * pile has the page either (§18.6). Undefined for nothing.
 */
function lossOf({ op, outcome }: HandledPage): "note" | "all" | undefined {
  const note = op.note !== undefined && op.note.trim() !== "";
  if (outcome.kind !== "already-placed" || outcome.item !== undefined)
    return note ? "note" : undefined;
  const typed = [op.type, op.manualPreview, op.manualPrice, op.userTags?.[0]];
  return note || typed.some((value) => value !== undefined) ? "all" : undefined;
}
