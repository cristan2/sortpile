/**
 * The Cards and Pile rows as they show, read from the page: what the arrow keys go through (SPEC §7.5). The
 * page is what knows them, after every search, filter, sort and limit, and looking them up on a key press
 * costs the Cards nothing when the Board renders (§14.1).
 */

const CARD = "[data-card-id]";
const PILE_ROW = "[data-item-id]";
/** What holds the rows of the open Pile, or of the search of all Piles. */
const PILE_ROWS = "[data-rows]";
/** A List shrunk to its header (§7.12) keeps its Cards, hidden. */
const SHOWN_CARDS = `.list:not(.shrunk) ${CARD}`;

const all = (within: Element | null | undefined, selector: string) => [
  ...(within?.querySelectorAll<HTMLElement>(selector) ?? []),
];

const middle = (box: DOMRect): number => (box.top + box.bottom) / 2;

/** The Card or Pile row that an element is, or is in. */
export function rowOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>(`${CARD}, ${PILE_ROW}`)
    : null;
}

/** The rows that ↑/↓ go through from this one: its Column's Cards, List after List, or its Pile's rows. */
function rowsAround(row: HTMLElement): HTMLElement[] {
  return row.matches(CARD)
    ? all(row.closest(".column"), SHOWN_CARDS)
    : all(row.closest(PILE_ROWS), PILE_ROW);
}

/** The Card or row one place above (`step` -1) or below. */
export function rowBeyond(
  row: HTMLElement,
  step: -1 | 1,
): HTMLElement | undefined {
  const rows = rowsAround(row);
  return rows[rows.indexOf(row) + step];
}

/** The ids of the Cards shown in a Card's List, in order. */
export function shownCardIds(card: HTMLElement): string[] {
  return all(card.closest(".cards"), CARD).map(
    (other) => other.dataset["cardId"] ?? "",
  );
}

/** Whether a row's middle shows in what scrolls it, rather than being scrolled out of it. */
function inView(row: HTMLElement): boolean {
  const scroller = row.closest(`.scroller, ${PILE_ROWS}`);
  if (scroller === null) return true;
  const { top, bottom } = scroller.getBoundingClientRect();
  const at = middle(row.getBoundingClientRect());
  return at >= top && at <= bottom;
}

/** The row nearest in height to `from`, among those in view if any is. */
function levelWith(
  from: HTMLElement,
  rows: readonly HTMLElement[],
): HTMLElement | undefined {
  const shown = rows.filter(inView);
  const at = middle(from.getBoundingClientRect());
  let nearest: HTMLElement | undefined;
  let least = Infinity;
  for (const row of shown.length > 0 ? shown : rows) {
    const distance = Math.abs(middle(row.getBoundingClientRect()) - at);
    if (distance < least) [nearest, least] = [row, distance];
  }
  return nearest;
}

/**
 * The Card or row to the side of this one, level with it: in the nearest Column there that shows a Card, or
 * among the Pile's rows, which are left of the first Column.
 */
export function rowBeside(
  row: HTMLElement,
  side: "left" | "right",
): HTMLElement | undefined {
  const columns = all(document.querySelector(".board"), ".column");
  const isCard = row.matches(CARD);
  if (!isCard && side === "left") return undefined;
  // Before the first Column for a Pile row.
  const at = columns.findIndex((column) => column.contains(row));
  const beyond =
    side === "left" ? columns.slice(0, at).reverse() : columns.slice(at + 1);
  for (const column of beyond) {
    const cards = all(column, SHOWN_CARDS);
    if (cards.length > 0) return levelWith(row, cards);
  }
  if (side === "right") return undefined;
  // The panel's own Piles stay in the page, hidden, while a search's results take their place.
  const pile = all(document.body, PILE_ROWS).find(
    (rows) => rows.getClientRects().length > 0,
  );
  return levelWith(row, all(pile, PILE_ROW));
}

/** Gives a Card or row the focus, in view with no animation (§1) unless `scrolls` is false. */
export function focusRow(row: HTMLElement, scrolls = true): void {
  row.focus({ preventScroll: true });
  if (scrolls) row.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Gives the focus back to a Card or row that lost it, or to the one that now shows the same Card or Item. */
export function refocusRow(row: HTMLElement, scrolls = true): void {
  const { cardId, itemId } = row.dataset;
  const same =
    cardId === undefined
      ? `[data-item-id="${CSS.escape(itemId ?? "")}"]`
      : `[data-card-id="${CSS.escape(cardId)}"]`;
  const again = row.isConnected
    ? row
    : document.querySelector<HTMLElement>(same);
  if (again !== null) focusRow(again, scrolls);
}

/**
 * Notes where a Card or row is before it moves away. Call what it returns once the page has changed: it gives
 * the focus to the next Card or row there, or to the previous one when it was the last. With none left, the
 * List's title or the Pile's name takes it, so that the same key pressed again moves nothing else.
 *
 * A Placed row (§3.4) is passed over for one that isn't, since a key that sends rows to Lists would do nothing on it.
 */
export function placeInRows(row: HTMLElement): () => void {
  const isCard = row.matches(CARD);
  const container = row.closest<HTMLElement>(isCard ? ".cards" : PILE_ROWS);
  const selector = isCard ? CARD : PILE_ROW;
  const before = all(container, selector);
  const above = before.slice(0, before.indexOf(row));
  const { itemId } = row.dataset;
  const name = isCard
    ? row.closest(".list")?.querySelector<HTMLElement>("header .name")
    : (row.closest(".pile")?.querySelector<HTMLElement>("button.header") ??
      container);
  return () => {
    // Looked up again rather than taken from `before`: a limit on the rows shown lets others in (§7.2).
    const rows = all(container, selector);
    // With "Show placed" on, the moved Item's row stays, and an Item in two Piles has two.
    const other = (candidate: HTMLElement) =>
      candidate !== row && (isCard || candidate.dataset["itemId"] !== itemId);
    const last = above.findLast((r) => r.isConnected && other(r));
    const below = rows
      .slice(last === undefined ? 0 : rows.indexOf(last) + 1)
      .filter(other);
    const next =
      below.find((r) => !r.classList.contains("placed")) ?? below[0] ?? last;
    if (next !== undefined) focusRow(next);
    else if (!row.isConnected) name?.focus();
  };
}
