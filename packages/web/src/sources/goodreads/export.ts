// The Goodreads library export (§6 `goodreads-csv`; docs/measurements/K1.md §7): one row per book, and the
// shelves it is on. Only what sortpile uses is read out of a row: the user's reviews, spoilers and private
// notes go no further than `parseCsv`.
import {
  GOODREADS_BOOK_ID,
  isbn13Of,
  mergeTags,
  ownRatingFromStars,
  SITE_NAMES,
  splitTags,
  type RowTitle,
  type SourceRow,
  type Timestamp,
} from "@sortpile/core";
import { isBlank, parseCsv, withHeader } from "../csv.ts";
import { parseDate } from "../date.ts";

/** Goodreads' own shelves, in the order it lists them, with the names its site shows. */
const BUILT_IN_SHELVES: ReadonlyMap<string, string> = new Map([
  ["to-read", "Want to Read"],
  ["currently-reading", "Currently Reading"],
  ["read", "Read"],
]);

/** The columns that tell a Goodreads export from another CSV file: those without which no shelf can be read. */
const REQUIRED_COLUMNS = [
  "Book Id",
  "Title",
  "Author",
  "Bookshelves",
  "Exclusive Shelf",
] as const;

/** Where Goodreads gives the export. */
export const HOW_TO_EXPORT =
  "On goodreads.com, on a computer, choose My Books, Import and export, Export Library.";
export const NOT_A_GOODREADS_EXPORT = `This file isn't a Goodreads library export. ${HOW_TO_EXPORT} Then upload the CSV file it gives.`;
export const NO_BOOKS = `This Goodreads export has no books. ${HOW_TO_EXPORT} Then upload the CSV file it gives.`;
export const CUT_SHORT = `This Goodreads export is incomplete: its last row is cut short. ${HOW_TO_EXPORT} Then upload the whole CSV file it gives.`;

/** A book of the export. */
export interface GoodreadsBook {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  /** Its ISBN-13, when the export has a valid ISBN of either form. */
  readonly isbn?: string;
  readonly ownRating?: number;
  readonly addedAt?: Timestamp;
  /** Every shelf it is on, a built-in one and the user's, by the export's names. */
  readonly shelves: readonly string[];
  /** Its place on each shelf that has one: the read shelf has none. */
  readonly positions: ReadonlyMap<string, number>;
}

/** A shelf of the export, and how many of its books are on it. */
export interface GoodreadsShelf {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

/** A shelf's name: the site's for a built-in one, the user's own for any other. */
export function shelfName(shelf: string): string {
  return BUILT_IN_SHELVES.get(shelf) ?? shelf;
}

/** Trimmed, with runs of spaces, which some of the export's names hold, made one. */
function clean(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** An ISBN of the export, `="0441013597"` or `=""`, as an ISBN-13. */
function parseIsbn(field: string | undefined): string | undefined {
  return isbn13Of((field ?? "").replace(/[="]/g, ""));
}

/** `sand (#2), favourites (#1)` as each shelf's position. */
function parsePositions(field: string | undefined): Map<string, number> {
  const positions = new Map<string, number>();
  for (const part of (field ?? "").split(",")) {
    const match = /^(.+) \(#(\d+)\)$/.exec(part.trim());
    if (match !== null) positions.set(match[1]!, Number(match[2]));
  }
  return positions;
}

function parseBook(record: Record<string, string>): GoodreadsBook | undefined {
  const id = clean(record["Book Id"]);
  if (!GOODREADS_BOOK_ID.test(id)) return undefined;
  const isbn = parseIsbn(record["ISBN13"]) ?? parseIsbn(record["ISBN"]);
  const ownRating = ownRatingFromStars(record["My Rating"]);
  const addedAt = parseDate(record["Date Added"]?.replaceAll("/", "-"));
  return {
    id,
    title: clean(record["Title"]),
    author: clean(record["Author"]),
    ...(isbn === undefined ? {} : { isbn }),
    ...(ownRating === undefined ? {} : { ownRating }),
    ...(addedAt === undefined ? {} : { addedAt }),
    // `Bookshelves` leaves out `read`, so the built-in shelf is read from `Exclusive Shelf`.
    shelves: mergeTags(
      splitTags(record["Exclusive Shelf"]),
      splitTags(record["Bookshelves"]),
    ),
    positions: parsePositions(record["Bookshelves with positions"]),
  };
}

/**
 * The books of an export, newest added first, those added on one day in the file's order. Throws, with a
 * message to show as is, when the text is another file, holds no book, or stops within a row: a refresh from a
 * partial download would remove the books it lacks. A cut between two rows can't be told.
 */
export function parseGoodreadsExport(text: string): GoodreadsBook[] {
  const [first = [], ...records] = parseCsv(text);
  const header = first.map((column) => column.trim());
  if (!REQUIRED_COLUMNS.every((column) => header.includes(column)))
    throw new Error(NOT_A_GOODREADS_EXPORT);
  const last = records.findLast((record) => !isBlank(record));
  if (last !== undefined && last.length < header.length)
    throw new Error(CUT_SHORT);
  const books = withHeader(header, records)
    .map(parseBook)
    .filter((book) => book !== undefined);
  if (books.length === 0) throw new Error(NO_BOOKS);
  return books.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
}

/** The shelves that hold a book: the built-in ones in the site's order, then the user's by name. */
export function shelvesOf(books: readonly GoodreadsBook[]): GoodreadsShelf[] {
  const counts = new Map<string, number>();
  for (const { shelves } of books)
    for (const shelf of shelves)
      counts.set(shelf, (counts.get(shelf) ?? 0) + 1);
  const custom = [...counts.keys()]
    .filter((shelf) => !BUILT_IN_SHELVES.has(shelf))
    .sort((a, b) => a.localeCompare(b));
  return [...BUILT_IN_SHELVES.keys(), ...custom].flatMap((id) => {
    const count = counts.get(id);
    return count === undefined ? [] : [{ id, name: shelfName(id), count }];
  });
}

function bookRow(book: GoodreadsBook, shelf: string): SourceRow {
  const { id: goodreadsId, title, author, isbn, positions } = book;
  const rank = positions.get(shelf);
  const userTags = book.shelves.filter((name) => !BUILT_IN_SHELVES.has(name));
  const rowTitle: RowTitle = {
    title,
    ...(author === "" ? {} : { authors: [author] }),
  };
  return {
    targetUrl: `https://www.goodreads.com/book/show/${goodreadsId}`,
    catalogQuery: isbn === undefined ? { goodreadsId } : { isbn, goodreadsId },
    ...(title === ""
      ? {}
      : {
          rowTitle,
          fallbackPreview: { ...rowTitle, site: SITE_NAMES.goodreads },
        }),
    ...(rank === undefined ? {} : { rank }),
    ...(book.addedAt === undefined ? {} : { addedToSourceAt: book.addedAt }),
    ...(book.ownRating === undefined ? {} : { ownRating: book.ownRating }),
    ...(userTags.length === 0 ? {} : { userTags }),
  };
}

/**
 * The rows of a shelf (§6): ranked by their position on it, the ones without a position newest added first.
 * A built-in shelf can be empty. One of the user's that no book is on may have been renamed or deleted, which
 * the export doesn't tell from emptied, so it throws the message its Pile header shows.
 */
export function shelfRows(
  books: readonly GoodreadsBook[],
  shelf: string,
): SourceRow[] {
  const rows = books
    .filter((book) => book.shelves.includes(shelf))
    .map((book) => bookRow(book, shelf));
  if (rows.length === 0 && !BUILT_IN_SHELVES.has(shelf))
    throw new Error(
      `This export has no books on the shelf ${shelf}. If you renamed it at Goodreads, add it again under its new name.`,
    );
  return rows;
}
