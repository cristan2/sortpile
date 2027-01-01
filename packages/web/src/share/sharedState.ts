// A Share link's copy as the State the Board's components read (SPEC §13.4): one Locked Board, in memory only.
import {
  emptyState,
  hostAndPath,
  type Board,
  type Card,
  type Entity,
  type Id,
  type Item,
  type List,
  type SharedCard,
  type SharedCopy,
  type State,
} from "@sortpile/core";

/** A copy has no ids and no dates (§13.1), so these are made up. */
const entity = (id: Id): Entity => ({ id, createdAt: 0, updatedAt: 0 });

/**
 * A picture's address, unless it is on our own host or isn't an address: a picture there would send our server
 * a request with the viewer's own session, such as one that starts a sign-in (§13.4.1).
 */
function otherSitePicture(
  imageUrl: string | undefined,
  ownHost: string,
): string | undefined {
  if (imageUrl === undefined || !URL.canParse(imageUrl)) return undefined;
  return new URL(imageUrl).hostname === ownHost ? undefined : imageUrl;
}

/**
 * The Item a shared Card shows. It always has a preview, whose title is what the Card would show without
 * one, so that no Card tells a viewer how to get it a preview (§5.4).
 */
function sharedItem(
  id: Id,
  card: SharedCard,
  gameId: string,
  ownHost: string,
): Item {
  const { targetUrl, text, type, completionTimes } = card;
  const { authors, rating, ratingLabel, releaseDate, runtime, storeFacts } =
    card;
  const imageUrl = otherSitePicture(card.imageUrl, ownHost);
  const content = targetUrl === undefined ? { text } : { targetUrl };
  const title = [card.title, text].find((t) => t !== undefined && t.trim());
  return {
    ...entity(id),
    ...content,
    metadataMode: "target",
    ...(type && { type }),
    preview: {
      title: title ?? (targetUrl === undefined ? "" : hostAndPath(targetUrl)),
      site: card.site ?? "",
      ...(authors && { authors }),
      ...(imageUrl !== undefined && { imageUrl }),
      ...(rating !== undefined && { rating }),
      ...(ratingLabel !== undefined && { ratingLabel }),
      ...(releaseDate !== undefined && { releaseDate }),
      ...(runtime !== undefined && { runtime }),
      ...(storeFacts && { storeFacts }),
      fetchedAt: 0,
    },
    // Completion times show only for the game of the Item's catalog entry (§5.8), which a copy leaves out.
    // Each Item gets a game of its own, or they would all be Duplicates.
    ...(completionTimes && {
      catalogEntry: { catalog: "igdb", id: gameId, url: "" },
      completionTimes: { ...completionTimes, gameId, fetchedAt: 0 },
    }),
    providerTags: [],
    userTags: [],
    origins: [],
  };
}

/** `ownHost` is the host name of the page, whose addresses are never shown as pictures. */
export function sharedState(copy: SharedCopy, ownHost: string): State {
  const boardId = "board";
  const lists: Record<Id, List> = {};
  const cards: Record<Id, Card> = {};
  const items: Record<Id, Item> = {};
  let count = 0;
  const columns = copy.columns.map((column) => ({
    id: `column-${++count}`,
    listIds: column.lists.map(({ title, color, cards: shared }) => {
      const listId = `list-${++count}`;
      const cardIds = shared.map((card) => {
        const n = ++count;
        const cardId = `card-${n}`;
        const itemId = `item-${n}`;
        items[itemId] = sharedItem(itemId, card, String(n), ownHost);
        const { titleOverride, note, color, checked } = card;
        cards[cardId] = {
          ...entity(cardId),
          listId,
          itemId,
          ...(titleOverride !== undefined && { titleOverride }),
          ...(note !== undefined && { note }),
          ...(color && { color }),
          ...(checked && { checked }),
        };
        return cardId;
      });
      lists[listId] = {
        ...entity(listId),
        boardId,
        title,
        ...(color && { color }),
        cardIds,
        filter: null,
        sort: null,
      };
      return listId;
    }),
  }));
  const board: Board = {
    ...entity(boardId),
    name: copy.name,
    columns,
    compact: copy.compact,
    ...(copy.simple && { simple: true }),
    // A copy has none (§13.1.4).
    showPrices: false,
    locked: true,
    filter: null,
    sort: null,
  };
  const empty = emptyState();
  return {
    ...empty,
    boards: { [boardId]: board },
    lists,
    cards,
    items,
    settings: { ...empty.settings, activeBoardId: boardId },
  };
}
