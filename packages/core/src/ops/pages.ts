// A page handed over by another program: where it goes (SPEC §18.3, §18.6, §18.7), and what its Item keeps of
// it (§18.4, §18.5).
import { isItadUrl } from "../api/itad.ts";
import { hasLookup, typeOfUrl } from "../model/catalog.ts";
import { duplicateKeys, targetKey } from "../model/duplicates.ts";
import { equalData } from "../model/equal.ts";
import { metadataUrl } from "../model/item.ts";
import { typeOfPage } from "../model/page-type.ts";
import { defaultPileId, isOwnPile } from "../model/pile-order.ts";
import { boardItems, placingCardOfUrl } from "../model/placement.ts";
import type { State } from "../model/state.ts";
import { mergeTags } from "../model/tags.ts";
import type {
  Board,
  Id,
  Item,
  ItemType,
  Preview,
  Price,
  Settings,
  Timestamp,
} from "../model/types.ts";
import { omit } from "./helpers.ts";
import { withManualPrice, withType } from "./itemOptions.ts";
import type { AddPageOperation, PageDestination } from "./operation.ts";
import { NEVER_FETCHED } from "./sources.ts";

/** What `addPage` does with the page's Item in the Own piles. */
export interface PageItem {
  readonly itemId: Id;
  /** `unchanged`: an Own pile had it, and the page says nothing new. */
  readonly change: "added" | "updated" | "unchanged";
}

/** What an `addPage` operation does with its page. */
export type PageOutcome =
  /** A Card at the end of this List. */
  | { readonly kind: "list"; readonly listId: Id; readonly item: PageItem }
  /** A Card on a new List of this Board. */
  | {
      readonly kind: "new-list";
      readonly boardId: Id;
      readonly title: string;
      readonly item: PageItem;
    }
  /**
   * No new Card, whichever Own pile the Item is in: the name is from when My pile was the only one, and the senders
   * there are read it. `refused` says why the destination asked for can't take one (§18.7): its List or Board is
   * gone, or the Board is locked. Missing when none was asked for.
   */
  | {
      readonly kind: "my-pile";
      readonly refused?: "gone" | "locked";
      readonly item: PageItem;
    }
  /**
   * No new Card (§18.6): this one, on this List, already places the page's Item or a Duplicate on the
   * destination's Board. `item` is missing when no Own pile has the page: then nothing changes.
   */
  | {
      readonly kind: "already-placed";
      readonly cardId: Id;
      readonly listId: Id;
      readonly item?: PageItem;
    }
  /** Nothing changes (§18.3): the page was handed over before, and its Item is there. */
  | { readonly kind: "repeated" };

/**
 * What `addPage` will do with a page in this State. The operation follows it, so a caller that asks right
 * before applying can tell the user where the page went. A page already on a locked Board counts as already
 * there. It checks nothing for the operation, which may still throw; for a page an Own pile has, it throws for the
 * same Manual price.
 */
export function pageOutcome(state: State, op: AddPageOperation): PageOutcome {
  if (Object.hasOwn(state.items, op.id)) return { kind: "repeated" };
  const { destination } = op;
  const board = boardOf(state, destination);
  const known = itemOfPage(state, op.targetUrl, board);
  const item: PageItem =
    known === undefined
      ? { itemId: op.id, change: "added" }
      : { itemId: known.id, change: changeOf(state, known, op) };
  if (destination === undefined) return { kind: "my-pile", item };
  if (board === undefined) return { kind: "my-pile", refused: "gone", item };
  const card = placingCardOfUrl(state, board, op.targetUrl);
  if (card !== undefined)
    return {
      kind: "already-placed",
      cardId: card.id,
      listId: card.listId,
      // A second Item in an Own pile would be a Duplicate nobody asked for.
      ...(known !== undefined && { item }),
    };
  if (board.locked === true)
    return { kind: "my-pile", refused: "locked", item };
  return "listId" in destination
    ? { kind: "list", listId: destination.listId, item }
    : {
        kind: "new-list",
        boardId: board.id,
        title: destination.newListTitle,
        item,
      };
}

/** The Board a destination is on. Undefined for none, or one that is gone. */
function boardOf(
  state: State,
  destination: PageDestination | undefined,
): Board | undefined {
  if (destination === undefined) return undefined;
  const boardId =
    "listId" in destination
      ? ownRecord(state.lists, destination.listId)?.boardId
      : destination.boardId;
  return boardId === undefined ? undefined : ownRecord(state.boards, boardId);
}

/**
 * The Own pile a new page's Item goes to (§18.3): the one it names, or else the Default Pile of its destination's
 * Board, also when that Board is locked.
 */
export function pileOfPage(
  state: State,
  { pileId, destination }: Pick<AddPageOperation, "pileId" | "destination">,
): Id {
  return pileId !== undefined && isOwnPile(state, pileId)
    ? pileId
    : defaultPileId(state, boardOf(state, destination));
}

function changeOf(
  state: State,
  item: Item,
  op: AddPageOperation,
): PageItem["change"] {
  // Any time will do here: a Manual price that is typed again as it was keeps its date.
  const next = withPage(item, op, item.updatedAt, state.settings.typeMappings);
  return next === item ? "unchanged" : "updated";
}

/**
 * The Item in the Own piles with a page's address (its normalized Target URL, §5.2). Of several, one with a Card on
 * the destination's Board, or else the newest.
 */
function itemOfPage(
  state: State,
  targetUrl: string,
  board: Board | undefined,
): Item | undefined {
  const key = targetKey(targetUrl);
  const items = Object.values(state.items).filter(
    (item) => item.ownPileId !== undefined && duplicateKeys(item).includes(key),
  );
  if (items.length < 2) return items[0];
  const onBoard = new Set(board === undefined ? [] : boardItems(state, board));
  const placed = items.filter((item) => onBoard.has(item));
  return (placed.length > 0 ? placed : items).reduce((newest, item) =>
    item.createdAt > newest.createdAt ? item : newest,
  );
}

/**
 * An Item of an Own pile, new or not, with what its page gave and what the user typed (§18.4, §18.5). What the
 * user typed wins, and a title, an image, a Type or tags the Item has stay unless they typed another. The same
 * object when nothing changes, so that a page handed over twice changes it once. A new Item gives the Type of its
 * Own pile as `pileType`, for want of any other (§5.5.3).
 */
export function withPage(
  item: Item,
  op: AddPageOperation,
  now: Timestamp,
  typeMappings: Settings["typeMappings"],
  pileType?: ItemType,
): Item {
  const preview = pagePreview(item, op.preview);
  const manualPreview = pageManualPreview(item, op);
  let next: Item = {
    ...item,
    ...(preview !== undefined && { preview }),
    ...(manualPreview !== undefined && { manualPreview }),
    userTags: mergeTags(item.userTags, op.userTags),
  };
  next = withPageType(next, op, typeMappings, pileType);
  if (op.manualPrice !== undefined) {
    const typed = withManualPrice(next, op.manualPrice, now);
    const old = item.manualPrice;
    // The same Price typed again keeps its date.
    if (
      old === undefined ||
      !equalData(typed.manualPrice, {
        ...old,
        fetchedAt: typed.manualPrice!.fetchedAt,
      })
    )
      next = typed;
  }
  return equalData(item, next) ? item : next;
}

/** The Item with the Type the user gave, or else its own, or else its URL's or its page's (§5.5.1), or `pileType`. */
function withPageType(
  item: Item,
  { type: typed, pageType }: AddPageOperation,
  typeMappings: Settings["typeMappings"],
  pileType: ItemType | undefined,
): Item {
  const type =
    typed ??
    item.type ??
    typeOfUrl(item.targetUrl!) ??
    (pageType === undefined ? undefined : typeOfPage(pageType, typeMappings)) ??
    pileType;
  if (type === undefined)
    return pageType === undefined ? item : { ...item, pageType };
  return withType(omit(item, "pageType") as Item, type);
}

/**
 * Whether the Item shows its own page's preview, not a catalog entry's or a custom Metadata URL's (§5.4):
 * then what the page gave would be out of place.
 */
function showsOwnPage(item: Item): boolean {
  return metadataUrl(item) === item.targetUrl;
}

/** Whether a preview has neither a title nor an image. */
function isBlank(preview: Preview): boolean {
  return preview.title.trim() === "" && preview.imageUrl === undefined;
}

/** A preview with what it lacks taken from another of the same page, and with the Price to keep of the two. */
function filledFrom(preview: Preview, other: Preview, price?: Price): Preview {
  return {
    ...other,
    ...preview,
    ...(preview.title.trim() === "" && { title: other.title }),
    ...(price !== undefined && { price }),
  };
}

/**
 * The Item's preview once its page gave `page` (§18.5, §18.6), undefined for none.
 *
 * - For a page that no lookup knows it is what the page gave, as if fetched when it was read, unless the Item
 *   holds something newer.
 * - For one that a lookup knows, or whose Price depends on the Store country, it stands in until the answer
 *   comes, so it counts as never fetched. An answer stays.
 *
 * Either way, what one of the two lacks comes from the other: a page that gives no image, say, doesn't take
 * the Item's away.
 */
function pagePreview(
  item: Item,
  page: Preview | undefined,
): Preview | undefined {
  const old = item.preview;
  if (page === undefined) return old;
  const known = hasLookup(item.targetUrl!);
  const answered = old !== undefined && old.fetchedAt !== NEVER_FETCHED;
  // A film's stand-in stays its page's while its catalog entry's preview is on its way.
  const standsIn = known && !answered && item.metadataMode !== "custom";
  if (!showsOwnPage(item) && !standsIn) return old;
  const askAtOnce = known || isItadUrl(item.targetUrl!);
  const read =
    askAtOnce && !answered ? { ...page, fetchedAt: NEVER_FETCHED } : page;
  // With nothing to show, it would only keep the page from being fetched.
  if (old === undefined) return isBlank(page) ? undefined : read;
  const price = newerPrice(old.price, page.price);
  const oldStays = askAtOnce ? answered : old.fetchedAt > page.fetchedAt;
  return oldStays ? filledFrom(old, read, price) : filledFrom(read, old, price);
}

/** The Price to keep: a Store country's, which only a lookup gives (§5.7.3), or else the newer one. */
function newerPrice(
  old: Price | undefined,
  read: Price | undefined,
): Price | undefined {
  if (old === undefined || read === undefined) return old ?? read;
  return old.country !== undefined || old.fetchedAt > read.fetchedAt
    ? old
    : read;
}

/**
 * The Item's manual preview (§18.4, §18.5): what the user typed for the page, else the Item's own, else the
 * page's title and image when no lookup knows it, since the server may be given a sign-in page instead.
 * The Item's own stays because nothing tells a typed title from one a page gave.
 */
function pageManualPreview(
  item: Item,
  { preview, manualPreview: typed }: AddPageOperation,
): Item["manualPreview"] {
  const page =
    hasLookup(item.targetUrl!) || !showsOwnPage(item) ? undefined : preview;
  const own = item.manualPreview;
  const title =
    [typed?.title, own?.title, page?.title].find(
      (value) => value !== undefined && value.trim() !== "",
    ) ?? "";
  const imageUrl = typed?.imageUrl ?? own?.imageUrl ?? page?.imageUrl;
  if (title === "" && imageUrl === undefined) return own;
  return { title, ...(imageUrl !== undefined && { imageUrl }) };
}

function ownRecord<T>(records: Readonly<Record<Id, T>>, id: Id): T | undefined {
  return Object.hasOwn(records, id) ? records[id] : undefined;
}
