// What a Source delivers, how its Items are told apart, and in what order its Pile lists them (SPEC §4).
import { isUrl } from "../model/item.ts";
import type { State } from "../model/state.ts";
import type {
  CatalogEntry,
  Id,
  ItemCatalogQuery,
  Item,
  ItemContent,
  Preview,
  RowTitle,
  Source,
  SourceKind,
  TitleYearQuery,
  Timestamp,
} from "../model/types.ts";
import { normalizeUrl } from "../urls/normalize.ts";

/** A preview a Source row brings with it: a Preview without its fetch time, which the refresh that stores it sets. */
export type RowPreview = Omit<Preview, "fetchedAt">;

/**
 * One row of a Source's fetch: a Target URL or a text, the Source's own rank for it when it has one
 * (§4.2), and when it was added to the Source, when the Source says. A row may also bring the Item's
 * preview, for Sources whose pages no provider may fetch (a Letterboxd export, ADR 0004), and the title
 * and year to look its catalog entry up with (§5.5.4). A row whose Source names the film's catalog entry
 * itself (a Letterboxd RSS entry's `tmdb:movieId`) brings that exact match. A row may bring the user's
 * own rating, when they gave it, and like (Letterboxd's), which its refresh keeps on the Item's origin.
 * Its `ownRatedAt` is when the rating was given, or, on a row without one, the day the Source knew the
 * Item unrated: a refresh keeps an origin's rating dated later than either (§4.3).
 */
export type SourceRow = ItemContent & {
  readonly rank?: number;
  readonly addedToSourceAt?: Timestamp;
  readonly ownRating?: number;
  readonly ownRatedAt?: Timestamp;
  readonly liked?: true;
  /** The User tags the Source gives the Item (a Letterboxd diary entry's Tags), kept on its origin. */
  readonly userTags?: readonly string[];
  readonly preview?: RowPreview;
  /**
   * A preview shown only until the Target URL's own is fetched, for a page a provider fetches but that
   * may be gone (a delisted GOG game's redirects to the store's catalog, §6): stored only on an Item
   * with no preview, as never fetched, so the preview loader still asks for the page's.
   */
  readonly fallbackPreview?: RowPreview;
  readonly catalogQuery?: ItemCatalogQuery;
  /** A book's title and authors, which show over its catalog entry's (§5.5.5). */
  readonly rowTitle?: RowTitle;
  readonly catalogEntry?: CatalogEntry;
};

/** Starts the identity of a Plain-text Item. No key `normalizeUrl` makes starts with it. */
const TEXT_KEY_PREFIX = "text:";

/**
 * The identity of an Item within a Source (§4.3): the normalized Target URL (§5.2), or the text of a
 * Plain-text Item. A URL that doesn't normalize keeps its own trimmed spelling.
 */
export function contentKey(content: ItemContent): string {
  if (content.text !== undefined) return TEXT_KEY_PREFIX + content.text;
  return normalizeUrl(content.targetUrl) ?? content.targetUrl.trim();
}

/** Starts the identity of a film told apart by its title and year. No other key starts with it. */
const FILM_KEY_PREFIX = "film:";

/** The XML entities by name, the only named ones a Letterboxd title holds escaped (F1). */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** The largest Unicode code point. */
const MAX_CODE_POINT = 0x10ffff;
const HEX = 16;
const DECIMAL = 10;

/**
 * Decodes the HTML entities of a text once: numeric ones (`&#039;`, `&#x27;`) and the XML names. An
 * unknown or broken one stays as written.
 */
export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g,
    (
      whole,
      hex: string | undefined,
      dec: string | undefined,
      name: string | undefined,
    ) => {
      if (name !== undefined) return NAMED_ENTITIES[name] ?? whole;
      const code =
        hex !== undefined ? parseInt(hex, HEX) : parseInt(dec ?? "", DECIMAL);
      return Number.isFinite(code) && code > 0 && code <= MAX_CODE_POINT
        ? String.fromCodePoint(code)
        : whole;
    },
  );
}

/**
 * A film's identity by its title and year (F1 §4): HTML entities decoded, NFC-normalized, exact case.
 * Both the Letterboxd export and its RSS feed come from Letterboxd's own data, so no folding is needed.
 */
export function filmKey(film: TitleYearQuery): string {
  return `${FILM_KEY_PREFIX}${decodeEntities(film.title).normalize("NFC")}\u0000${film.year}`;
}

/** The Source kinds whose Items are told apart by the film's title and year rather than by URL (§6). */
const KINDS_BY_FILM: ReadonlySet<SourceKind> = new Set(["letterboxd-diary"]);

/** Whether a Source of `kind` tells its Items apart by the film's title and year rather than by URL (§6). */
export function identifiesByFilm(kind: SourceKind): boolean {
  return KINDS_BY_FILM.has(kind);
}

/** What a row or an Item is told apart by: its content, and the title and year its Source row gave. */
export type Identifiable = ItemContent & {
  readonly catalogQuery?: ItemCatalogQuery | undefined;
};

/**
 * The identity of a row or an Item within a Source of `kind` (§4.3): for the Letterboxd diary, whose
 * export links (`boxd.it`) and feed links (`letterboxd.com/film/`) never match, the film's title and
 * year when it has both (§6); otherwise `contentKey`.
 */
export function identityKey(kind: SourceKind, thing: Identifiable): string {
  const query = thing.catalogQuery;
  if (identifiesByFilm(kind) && query !== undefined && "title" in query)
    return filmKey(query);
  return contentKey(thing);
}

/** Whether a row holds exactly one of a text and an `http(s)` Target URL. */
export function isValidRow(row: SourceRow): boolean {
  if (row.text !== undefined) return row.targetUrl === undefined;
  return typeof row.targetUrl === "string" && isUrl(row.targetUrl);
}

/**
 * Pile order (§4.2): the Source's own ranking first, lowest rank first, then the Items it doesn't
 * rank; within each, the order of delivery (`receivedIndex`). Items that don't name the Source come
 * last, in their stored order.
 */
export function pileOrder(
  source: Pick<Source, "id" | "itemIds">,
  items: Readonly<Record<Id, Item>>,
): Item[] {
  const entries = source.itemIds.flatMap((id, stored) => {
    const item = items[id];
    if (item === undefined) return [];
    const origin = item.origins.find((o) => o.sourceId === source.id);
    return [{ item, origin, stored }];
  });
  entries.sort((a, b) => {
    if (a.origin === undefined || b.origin === undefined)
      return (
        Number(a.origin === undefined) - Number(b.origin === undefined) ||
        a.stored - b.stored
      );
    const rankA = a.origin.sourceRank;
    const rankB = b.origin.sourceRank;
    if (rankA !== undefined && rankB !== undefined && rankA !== rankB)
      return rankA - rankB;
    if ((rankA === undefined) !== (rankB === undefined))
      return rankA === undefined ? 1 : -1;
    return a.origin.receivedIndex - b.origin.receivedIndex;
  });
  return entries.map((entry) => entry.item);
}

/** Whether a Pile other than this one, an Own pile's or a Source's, holds the Item too. */
function inAnotherPile(item: Item, pileId: Id): boolean {
  return (
    (item.ownPileId !== undefined && item.ownPileId !== pileId) ||
    item.origins.some((origin) => origin.sourceId !== pileId)
  );
}

/**
 * How many of a Pile's Items, an Own pile's or a Source's, another Pile holds too: what "Save and apply to all
 * Items" also changes there (§5.5.3), since an Item is shared.
 */
export function itemsInOtherPiles(state: State, pileId: Id): number {
  const source = state.sources[pileId];
  const items =
    source === undefined
      ? Object.values(state.items).filter((item) => item.ownPileId === pileId)
      : source.itemIds.map((id) => state.items[id]);
  return items.filter(
    (item) => item !== undefined && inAnotherPile(item, pileId),
  ).length;
}

/**
 * How many Cards deleting a Source with **Delete Cards** removes (§4.5): those of its Items that no
 * other Pile holds, which would otherwise become Orphans.
 */
export function cardsOnlyFromSource(state: State, sourceId: Id): number {
  const source = state.sources[sourceId];
  if (source === undefined) return 0;
  const leaving = new Set<Id>();
  for (const id of source.itemIds) {
    const item = state.items[id];
    if (item !== undefined && !inAnotherPile(item, sourceId)) leaving.add(id);
  }
  if (leaving.size === 0) return 0;
  let count = 0;
  for (const card of Object.values(state.cards))
    if (leaving.has(card.itemId)) count++;
  return count;
}
