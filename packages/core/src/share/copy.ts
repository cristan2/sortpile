// What a Share link holds (SPEC §13.1): a copy of one Board, made by the browser that shares it.
import { filterMatcher } from "../filter/filter.ts";
import { fetchedCompletionTimes } from "../model/completion-time.ts";
import type { CardColor } from "../model/card-color.ts";
import { isUrl, itemPreview, itemSite } from "../model/item.ts";
import type { State } from "../model/state.ts";
import type {
  Card,
  CompletionTimes,
  Id,
  Item,
  ItemContent,
  ItemType,
  Preview,
  StoreFacts,
} from "../model/types.ts";

/**
 * The version of the format. Raise it when an older page would show a new copy wrongly: a page reads only
 * its own version. An optional field that an older page may ignore doesn't need it.
 */
export const SHARE_COPY_VERSION = 1;

/** The store facts that go along. One added to the model stays out until it is named here. */
export const sharedStoreFacts = [
  "platforms",
  "deckCompatibility",
  "vrOnly",
  "vrSupported",
  "hasDemo",
  "earlyAccess",
  "comingSoon",
  "productKind",
] as const satisfies readonly (keyof StoreFacts)[];
export type SharedStoreFacts = Pick<
  StoreFacts,
  (typeof sharedStoreFacts)[number]
>;

/** The completion times that go along, all as fetched. */
export const sharedCompletionTimes = [
  "hastily",
  "normally",
  "completely",
  "count",
] as const satisfies readonly (keyof CompletionTimes)[];
export type SharedCompletionTimes = Pick<
  CompletionTimes,
  (typeof sharedCompletionTimes)[number]
>;

/** The fields of a shown preview that go along as they are (§13.1.3), beside its image, site and store facts. */
const sharedPreviewFields = [
  "title",
  "authors",
  "rating",
  "ratingLabel",
  "releaseDate",
] as const satisfies readonly (keyof Preview)[];

/** A Card with what its Item shows (§13.1.3): its Target URL or text, and the fields it has. */
export type SharedCard = ItemContent & {
  readonly titleOverride?: string;
  readonly color?: CardColor;
  /** Only when the user asked for notes. */
  readonly note?: string;
  /** Checked, unless the user left it out. */
  readonly checked?: true;
  readonly type?: ItemType;
  /** The title its Item shows. Missing when nothing gave one: the text or the Target URL names it then. */
  readonly title?: string;
  readonly imageUrl?: string;
  /** The site label (§7.3). */
  readonly site?: string;
  readonly authors?: readonly string[];
  readonly rating?: number;
  readonly ratingLabel?: string;
  readonly releaseDate?: string;
  readonly storeFacts?: SharedStoreFacts;
  readonly completionTimes?: SharedCompletionTimes;
};

export interface SharedList {
  readonly title: string;
  readonly color?: CardColor;
  /** In the order they show: a Card's Rank on list is its place here. */
  readonly cards: readonly SharedCard[];
}

/** The copy of a Board that a Share link opens. It has no ids and no dates: nothing in it leads back to a record. */
export interface ShareCopy {
  readonly version: typeof SHARE_COPY_VERSION;
  readonly name: string;
  readonly compact: boolean;
  /** The Columns, left to right, each with its Lists top to bottom, never empty. */
  readonly columns: readonly { readonly lists: readonly SharedList[] }[];
}

/** What the user chooses to share (§13.1). */
export interface ShareChoices {
  /** Whether the Cards that the Board's filter hides go along. */
  readonly hiddenCards: boolean;
  readonly notes: boolean;
  readonly checked: boolean;
}

/** *(defaults, §13.1)* */
export const DEFAULT_SHARE_CHOICES: ShareChoices = {
  hiddenCards: false,
  notes: false,
  checked: true,
};

/**
 * The copy of a Board as it is now. It names every field it takes, so that a field added to the model
 * later stays out until someone adds it here.
 */
export function makeShareCopy(
  state: State,
  boardId: Id,
  choices: ShareChoices,
): ShareCopy {
  const board = state.boards[boardId];
  if (board === undefined) throw new Error(`No Board ${boardId} to share.`);
  const passes = choices.hiddenCards
    ? () => true
    : filterMatcher(board.filter, state.sources);
  const list = (listId: Id): SharedList => {
    const { title, color, cardIds } = state.lists[listId]!;
    // Boards and Lists have no sort yet (§10.4), so the Cards show by Rank on list.
    const cards = cardIds.flatMap((cardId) => {
      const card = state.cards[cardId]!;
      const item = state.items[card.itemId]!;
      return passes(item) ? [sharedCard(card, item, choices)] : [];
    });
    return present<SharedList>({ title, color, cards });
  };
  return {
    version: SHARE_COPY_VERSION,
    name: board.name,
    compact: board.compact,
    columns: board.columns.map(({ listIds }) => ({ lists: listIds.map(list) })),
  };
}

function sharedCard(card: Card, item: Item, choices: ShareChoices): SharedCard {
  const preview = itemPreview(item);
  const times = fetchedCompletionTimes(item);
  const content: ItemContent =
    item.targetUrl === undefined
      ? { text: item.text }
      : { targetUrl: item.targetUrl };
  return {
    ...content,
    ...present<Omit<SharedCard, keyof ItemContent>>({
      titleOverride: card.titleOverride,
      color: card.color,
      note: choices.notes ? card.note : undefined,
      checked: choices.checked ? card.checked : undefined,
      type: item.type,
      ...pick(preview, sharedPreviewFields),
      site: itemSite(item),
      // An image typed by hand can be any text, and the view would drop what isn't a web address.
      imageUrl:
        preview.imageUrl !== undefined && isUrl(preview.imageUrl)
          ? preview.imageUrl
          : undefined,
      storeFacts:
        preview.storeFacts && pick(preview.storeFacts, sharedStoreFacts),
      // Without `normally` a Card shows no time (§5.8).
      completionTimes:
        times?.normally === undefined
          ? undefined
          : pick(times, sharedCompletionTimes),
    }),
  };
}

/** `T` with every field given, those that are missing as `undefined`. */
type Given<T> = { readonly [K in keyof Required<T>]: T[K] | undefined };

/** The fields that aren't `undefined`. */
function present<T extends object>(fields: Partial<Given<T>>): T {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as T;
}

function pick<T extends object, K extends keyof T>(
  value: T,
  keys: readonly K[],
): Pick<T, K> {
  return Object.fromEntries(
    keys.flatMap((key) =>
      value[key] === undefined ? [] : [[key, value[key]]],
    ),
  ) as Pick<T, K>;
}
