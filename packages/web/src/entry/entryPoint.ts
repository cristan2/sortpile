// The entry point for pages (SPEC §18, ADR 0010): another program in the same browser asks the open app for its
// Boards, and hands it pages to add, through messages on the app's own page.
import {
  allUserTags,
  boardListIds,
  checkRequest,
  ENTRY_POINT_VERSION,
  isOwnPile,
  mergeTags,
  pileIdsInOrder,
  placingCardOfUrl,
  type AddPageOperation,
  type CheckedQuestion,
  type CheckedRequest,
  type EntryPointAnswer,
  type EntryPointAnswers,
  type EntryPointReady,
  type Id,
  type PageDestination,
  type PageOutcome,
  type PageResult,
  type State,
} from "@sortpile/core";
import { pileName } from "../state/piles.ts";
import { waitedPagesText, type HandledPage } from "./waitedPages.ts";

/**
 * What became of each page stored since the app opened, by the id its sender made, or null once the app has
 * said it. A page whose answer came late is handed over again as one that waited: what the app says then is
 * what the first one did.
 */
type Unsaid = Map<Id, HandledPage | null>;

/** What the entry point needs of the app's store. */
export interface EntryPointStore {
  readonly state: State;
  /** Adds a page, and resolves once that is stored: undefined when it isn't. */
  addPage(op: AddPageOperation): Promise<PageOutcome | undefined>;
  /** Loads what another tab changed, and resolves to whether a change can be stored now. */
  catchUp(): Promise<boolean>;
  /** Moves a Card, and resolves to whether that is stored. */
  moveCardTo(cardId: Id, destination: PageDestination): Promise<boolean>;
  /** Shows a message until it is dismissed. */
  say(message: string): void;
}

/** The part of `window` that messages go through. */
export type MessageWindow = Pick<Window, "addEventListener" | "postMessage"> & {
  readonly location: Pick<Location, "origin">;
};

/**
 * Listens for messages, and answers each. Pages are taken once `ready` resolves (§18.9), which it also
 * announces, and each time only after `free`, which resolves when no download is about to replace the data. Until
 * then they wait, and questions are answered at once. Changes are made one at a time, in the
 * order they were asked for.
 */
export function openEntryPoint(
  store: EntryPointStore,
  ready: Promise<unknown>,
  free: () => Promise<void> = () => Promise.resolve(),
  target: MessageWindow = window,
  now: () => number = Date.now,
): void {
  const { origin } = target.location;
  let isReady = false;
  const unsaid: Unsaid = new Map();
  const send = (message: EntryPointAnswer | EntryPointReady) =>
    target.postMessage(message, origin);
  let latest: Promise<unknown> = ready.then(free).then(() => {
    isReady = true;
    send({ sortpile: "ready", version: ENTRY_POINT_VERSION });
  });
  /** Runs `change` after the changes asked for before it, also when one of them failed. */
  const inTurn = <T>(change: () => Promise<T>): Promise<T> => {
    const begin = () => free().then(change);
    const result = latest.then(begin, begin);
    latest = result;
    return result;
  };

  const answerTo = (
    question: CheckedQuestion,
  ): Promise<EntryPointAnswers[keyof EntryPointAnswers]> => {
    switch (question.kind) {
      case "hello":
        return Promise.resolve({ ready: isReady });
      case "boards":
        return Promise.resolve(boardsOf(store.state));
      case "placed":
        return Promise.resolve(placedOf(store.state, question.targetUrl));
      case "addPages":
        return inTurn(() => addPages(store, question, unsaid, now()));
      case "moveCard":
        return inTurn(() => moveCard(store, question));
    }
  };

  const respond = async (request: CheckedRequest): Promise<void> => {
    const { id } = request;
    const envelope = {
      sortpile: "answer",
      version: ENTRY_POINT_VERSION,
      id,
    } as const;
    if ("refused" in request) {
      send({ ...envelope, ok: false, reason: request.refused });
      return;
    }
    send({ ...envelope, ok: true, answer: await answerTo(request.question) });
  };

  target.addEventListener("message", (event) => {
    if (event.source !== target || event.origin !== origin) return;
    const request = checkRequest(event.data);
    if (request === undefined) return;
    respond(request).catch((error: unknown) =>
      console.error("sortpile could not answer a message.", error),
    );
  });
}

function boardsOf(state: State): EntryPointAnswers["boards"] {
  const { defaultPileId: mainDefault } = state.settings;
  return {
    boards: state.settings.boardOrder.flatMap((id) => {
      const board = state.boards[id];
      if (board === undefined) return [];
      return [
        {
          id,
          name: board.name,
          locked: board.locked === true,
          lists: boardListIds(board).flatMap((listId) => {
            const list = state.lists[listId];
            return list === undefined
              ? []
              : [{ id: listId, title: list.title }];
          }),
          ...(board.defaultPileId !== undefined && {
            defaultPileId: board.defaultPileId,
          }),
        },
      ];
    }),
    userTags: mergeTags(...Object.values(state.items).map(allUserTags)),
    piles: pileIdsInOrder(state)
      .filter((id) => isOwnPile(state, id))
      .map((id) => ({ id, name: pileName(state, id) })),
    ...(mainDefault !== undefined && { defaultPileId: mainDefault }),
  };
}

function placedOf(
  state: State,
  targetUrl: string,
): EntryPointAnswers["placed"] {
  return {
    cards: state.settings.boardOrder.flatMap((boardId) => {
      const card = placingCardOfUrl(state, state.boards[boardId], targetUrl);
      const list = card && state.lists[card.listId];
      if (card === undefined || list === undefined) return [];
      return [
        { cardId: card.id, boardId, listId: list.id, listTitle: list.title },
      ];
    }),
  };
}

async function addPages(
  store: EntryPointStore,
  { pages, waited }: Extract<CheckedQuestion, { kind: "addPages" }>,
  unsaid: Unsaid,
  now: number,
): Promise<EntryPointAnswers["addPages"]> {
  const results: PageResult[] = [];
  const handled: HandledPage[] = [];
  for (const page of pages) {
    if (page === undefined) {
      results.push({ stored: false, reason: "invalid" });
      continue;
    }
    const op = withoutFutureDates(page, now);
    const outcome = await store.addPage(op);
    if (outcome === undefined) {
      results.push({ stored: false, reason: "not-stored" });
      continue;
    }
    const first = unsaid.get(op.id);
    const news = first === undefined ? { op, outcome } : first;
    if (waited && news !== null) handled.push(news);
    unsaid.set(op.id, waited ? null : news);
    const list =
      "listId" in outcome ? store.state.lists[outcome.listId] : undefined;
    results.push({
      stored: true,
      outcome,
      ...(list !== undefined && { listTitle: list.title }),
    });
  }
  const text = waitedPagesText(store.state, handled);
  if (text !== undefined) store.say(text);
  return { pages: results };
}

/** The page with nothing dated later than now: a wrong clock would keep its Price from ever being updated. */
function withoutFutureDates(
  op: AddPageOperation,
  now: number,
): AddPageOperation {
  const { preview } = op;
  if (preview === undefined) return op;
  const { price } = preview;
  return {
    ...op,
    preview: {
      ...preview,
      ...(price !== undefined && {
        price: { ...price, fetchedAt: Math.min(price.fetchedAt, now) },
      }),
      fetchedAt: Math.min(preview.fetchedAt, now),
    },
  };
}

async function moveCard(
  store: EntryPointStore,
  { cardId, destination }: Extract<CheckedQuestion, { kind: "moveCard" }>,
): Promise<EntryPointAnswers["moveCard"]> {
  if (!(await store.catchUp())) return { moved: false, reason: "not-stored" };
  const { state } = store;
  const from = state.lists[state.cards[cardId]?.listId ?? ""];
  const board = from && state.boards[from.boardId];
  const toBoardId =
    "listId" in destination
      ? state.lists[destination.listId]?.boardId
      : destination.boardId;
  if (board === undefined || toBoardId !== board.id)
    return { moved: false, reason: "gone" };
  if (board.locked === true) return { moved: false, reason: "locked" };
  return (await store.moveCardTo(cardId, destination))
    ? { moved: true }
    : { moved: false, reason: "not-stored" };
}
