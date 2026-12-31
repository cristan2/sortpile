// A page handed over by another program: where it goes (SPEC §18.3, §18.6, §18.7), and what its Item keeps of
// it (§18.4, §18.5).
import { isItadUrl } from "../api/itad.ts";
import { hasLookup, typeOfUrl } from "../model/catalog.ts";
import { targetKey } from "../model/duplicates.ts";
import { metadataUrl } from "../model/item.ts";
import { typeOfPage } from "../model/page-type.ts";
import { boardItems, placingCardOfUrl } from "../model/placement.ts";
import type { State } from "../model/state.ts";
import { mergeTags } from "../model/tags.ts";
import type {
  Board,
  Id,
  Item,
  Preview,
  Price,
  Settings,
  Timestamp,
} from "../model/types.ts";
import { withManualPrice, withType } from "./itemOptions.ts";
import type { AddPageOperation } from "./operation.ts";
import { NEVER_FETCHED } from "./sources.ts";

/** What `addPage` does with the page's Item in My pile. */
export interface PageItem {
  readonly itemId: Id;
  /** `unchanged`: My pile had it, and the page says nothing new. */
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
   * No new Card. `refused` says why the destination asked for can't take one (§18.7): its List or Board is
   * gone, or the Board is locked. Missing when none was asked for.
   */
  | {
      readonly kind: "my-pile";
      readonly refused?: "gone" | "locked";
      readonly item: PageItem;
    }
  /**
   * No new Card (§18.6): this one, on this List, already places the page's Item or a Duplicate on the
   * destination's Board. `item` is missing when My pile doesn't have the page: then nothing changes.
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
 * there. Throws for a Manual price that isn't valid, as the operation does.
 */
export function pageOutcome(state: State, op: AddPageOperation): PageOutcome {
  if (Object.hasOwn(state.items, op.id)) return { kind: "repeated" };
  const { destination } = op;
  const boardId =
    destination === undefined
      ? undefined
      : "listId" in destination
        ? ownRecord(state.lists, destination.listId)?.boardId
        : destination.boardId;
  const board =
    boardId === undefined ? undefined : ownRecord(state.boards, boardId);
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
      // A second Item in My pile would be a Duplicate nobody asked for.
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
 * The Item in My pile with a page's address (its normalized Target URL, §5.2). Of several, one with a Card on
 * the destination's Board, or else the newest.
 */
function itemOfPage(
  state: State,
  targetUrl: string,
  board: Board | undefined,
): Item | undefined {
  const key = targetKey(targetUrl);
  const items = Object.values(state.items).filter(
    (item) =>
      item.inMyPile &&
      item.targetUrl !== undefined &&
      targetKey(item.targetUrl) === key,
  );
  if (items.length < 2) return items[0];
  const onBoard = new Set(board === undefined ? [] : boardItems(state, board));
  const placed = items.filter((item) => onBoard.has(item));
  return (placed.length > 0 ? placed : items).reduce((newest, item) =>
    item.createdAt > newest.createdAt ? item : newest,
  );
}

/**
 * An Item of My pile, new or not, with what its page gave and what the user typed (§18.4, §18.5). What the
 * user typed wins, and a title, an image, a Type or tags the Item has stay unless they typed another. The same
 * object when nothing changes, so that a page handed over twice changes it once.
 */
export function withPage(
  item: Item,
  op: AddPageOperation,
  now: Timestamp,
  typeMappings: Settings["typeMappings"],
): Item {
  const preview = pagePreview(item, op.preview);
  const manualPreview = pageManualPreview(item, op);
  let next: Item = {
    ...item,
    ...(preview !== undefined && { preview }),
    ...(manualPreview !== undefined && { manualPreview }),
    userTags: mergeTags(item.userTags, op.userTags),
  };
  next = withPageType(next, op, typeMappings);
  if (op.manualPrice !== undefined) {
    const typed = withManualPrice(next, op.manualPrice, now);
    const old = item.manualPrice;
    // The same Price typed again keeps its date.
    if (
      old === undefined ||
      !sameData(typed.manualPrice, {
        ...old,
        fetchedAt: typed.manualPrice!.fetchedAt,
      })
    )
      next = typed;
  }
  return sameData(item, next) ? item : next;
}

/** The Item with the Type the user gave, or else its own, or else its URL's or its page's (§5.5.1). */
function withPageType(
  item: Item,
  { type: typed, pageType }: AddPageOperation,
  typeMappings: Settings["typeMappings"],
): Item {
  const type =
    typed ??
    item.type ??
    typeOfUrl(item.targetUrl!) ??
    (pageType === undefined ? undefined : typeOfPage(pageType, typeMappings));
  if (type === undefined)
    return pageType === undefined ? item : { ...item, pageType };
  const { pageType: _answered, ...rest } = item;
  void _answered;
  return withType(rest as Item, type);
}

/**
 * Whether the Item shows its own page's preview, not a catalog entry's or a custom Metadata URL's (§5.4):
 * then what the page gave would be out of place.
 */
function showsOwnPage(item: Item): boolean {
  return metadataUrl(item) === item.targetUrl;
}

/** A preview with neither a title nor an image: kept, it would only keep the page from being fetched. */
function isBlank(preview: Preview): boolean {
  return preview.title.trim() === "" && preview.imageUrl === undefined;
}

/**
 * The Item's preview once its page gave `page` (§18.5), undefined for none.
 *
 * - For a page that no lookup knows it is what the page gave, as if fetched when it was read, unless the Item
 *   holds something newer.
 * - For one that a lookup knows, or whose Price depends on the Store country, it stands in until the answer
 *   comes, so it counts as never fetched. An answer stays, and the page fills in only what it lacks.
 *
 * Either way a page with no Price leaves the old one, with its own date.
 */
function pagePreview(
  item: Item,
  page: Preview | undefined,
): Preview | undefined {
  const old = item.preview;
  if (page === undefined || isBlank(page)) return old;
  const known = hasLookup(item.targetUrl!);
  const answered = old !== undefined && old.fetchedAt !== NEVER_FETCHED;
  // A film's stand-in stays its page's while its catalog entry's preview is on its way.
  const standsIn = known && !answered && item.metadataMode !== "custom";
  if (!showsOwnPage(item) && !standsIn) return old;
  const price = newerPrice(old?.price, page.price);
  const withPrice = (preview: Preview): Preview =>
    price === undefined ? preview : { ...preview, price };
  if (known || isItadUrl(item.targetUrl!))
    return withPrice(
      answered ? { ...page, ...old } : { ...page, fetchedAt: NEVER_FETCHED },
    );
  return withPrice(
    old !== undefined && old.fetchedAt > page.fetchedAt ? old : page,
  );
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

/** Whether two values of an Item hold the same data, key by key. */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if (!sameData(left[key], right[key])) return false;
  return true;
}

function ownRecord<T>(records: Readonly<Record<Id, T>>, id: Id): T | undefined {
  return Object.hasOwn(records, id) ? records[id] : undefined;
}
