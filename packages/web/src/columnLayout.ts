// How the Lists of a Column share its height (SPEC §7.12). Pure: the Board measures the Lists and applies
// what this returns, so the rule is tested without a browser.

/** A compact Card's height in pixels, about: one line of title and its padding (default). */
export const COMPACT_CARD_HEIGHT_PX = 32;
/** On a phone a compact Card is this many times as tall, so that a finger can grab it (default). */
export const COMPACT_CARD_PHONE_SCALE = 1.5;
/** An open List has room for this many compact Cards before any List gets more (default). */
export const LIST_MIN_CARDS = 3;
/** The room an open List has for its Cards before any other gets more, if it needs that much. */
export const LIST_MIN_CARDS_HEIGHT_PX = LIST_MIN_CARDS * COMPACT_CARD_HEIGHT_PX;
/** A List left less room than this for its Cards shrinks to its header instead: a sliver shows nothing. */
export const LIST_SHRINK_FLOOR_PX = COMPACT_CARD_HEIGHT_PX;

/** One List of a Column as last measured, top to bottom. */
export interface ListMeasure {
  readonly id: string;
  /** The List as its header alone, as a collapsed one shows. */
  readonly header: number;
  /** What an open List shows besides its header and Cards: the add box, a question. */
  readonly foot: number;
  /** All its Cards' height, so the room it needs to show them without scrolling. */
  readonly cards: number;
  /** Collapsed by the user: its header alone, and no room for Cards. */
  readonly collapsed: boolean;
}

/** What the rule gives an open List: room for its Cards, or its header alone. */
export interface ListRoom {
  /** The most height its Cards take; past it they scroll. */
  readonly cards: number;
  /** Shrunk to its header by the rule, for lack of room, but not collapsed. */
  readonly shrunk: boolean;
}

/**
 * The room of each open List of a Column `height` pixels tall, whose Lists are `gap` apart (§7.12).
 * Every List shows its header. An open List gets room for its Cards up to `minCards`, or less if it
 * needs less; the height to spare is then shared equally among the Lists that need more. When there is
 * not that much, the lowest Lists shrink first, each down to its header; the top List shrinks last, and
 * `keepOpen`, a List the app had to show a Card in, after it.
 *
 * A List that gets all it needs gets exactly that, fraction included, so it never scrolls; any other
 * room is rounded down to whole pixels, so the Lists never add up to more than the Column.
 */
export function shareColumnHeight(
  height: number,
  gap: number,
  lists: readonly ListMeasure[],
  keepOpen?: string,
  minCards: number = LIST_MIN_CARDS_HEIGHT_PX,
  shrinkFloor: number = LIST_SHRINK_FLOOR_PX,
): Map<string, ListRoom> {
  const open = lists.filter((list) => !list.collapsed);
  const rooms = new Map<string, { cards: number; shrunk: boolean }>(
    open.map((list) => [
      list.id,
      { cards: Math.min(list.cards, minCards), shrunk: false },
    ]),
  );
  const room = (list: ListMeasure) => rooms.get(list.id)!;
  const taken = (list: ListMeasure) =>
    room(list).shrunk ? 0 : list.foot + room(list).cards;

  const available =
    height -
    gap * Math.max(0, lists.length - 1) -
    lists.reduce((sum, list) => sum + list.header, 0);
  let used = open.reduce((sum, list) => sum + taken(list), 0);

  // Too little room: the lowest shrink first, the top List and then `keepOpen` last.
  const order = open.toReversed();
  const kept = order.findIndex((list) => list.id === keepOpen);
  if (kept >= 0) order.push(...order.splice(kept, 1));
  for (const list of order) {
    if (used <= available) break;
    const left = room(list).cards - (used - available);
    if (left >= shrinkFloor) {
      used -= room(list).cards - left;
      room(list).cards = left;
      break;
    }
    used -= taken(list);
    room(list).shrunk = true;
  }

  // Room to spare, as when a shrunk List gave up more than was lacking: shared equally among the open
  // Lists that need more, the least needy first, so that what one can't use goes to the others.
  let spare = Math.max(0, available - used);
  const needy = open
    .filter((list) => !room(list).shrunk && list.cards > room(list).cards)
    .sort((a, b) => a.cards - room(a).cards - (b.cards - room(b).cards));
  needy.forEach((list, index) => {
    const share = spare / (needy.length - index);
    const more = Math.min(list.cards - room(list).cards, share);
    room(list).cards += more;
    spare -= more;
  });

  return new Map(
    open.map((list): [string, ListRoom] => {
      const { cards, shrunk } = room(list);
      if (shrunk) return [list.id, { cards: 0, shrunk }];
      // All it needs, exactly as measured: rounded down, a List that fits would scroll by a fraction.
      if (cards >= list.cards) return [list.id, { cards: list.cards, shrunk }];
      return [list.id, { cards: Math.max(0, Math.floor(cards)), shrunk }];
    }),
  );
}
