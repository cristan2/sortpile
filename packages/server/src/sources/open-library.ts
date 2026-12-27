// The Open Library reading log Source (SPEC §6, §12.2): a public shelf, read page by page through the
// Open Library client's queue. Its facts are in docs/measurements/K1.md §6. The answers are user data, so
// nothing here is cached, and the username is never kept or logged (ADR 0002).
import {
  isOpenLibraryShelf,
  OPEN_LIBRARY_WORK_ID,
  openLibraryShelves,
  openLibraryUserOf,
  type OpenLibraryShelfBook,
  type OpenLibraryShelfResponse,
  type Timestamp,
} from "@sortpile/core";
import { UncachedError } from "../cache.ts";
import {
  coverUrl,
  idIn,
  list,
  textIn,
} from "../providers/openlibrary/books.ts";
import {
  ForbiddenError,
  NOT_FOUND,
  type OpenLibraryClient,
} from "../providers/openlibrary/client.ts";
import { SourceError, STATUS } from "./errors.ts";

/** Entries on one page. A larger `limit` is slower still (K1 §6), so Open Library's own is kept. */
export const OPEN_LIBRARY_SHELF_PAGE_SIZE = 100;

/**
 * The most pages read of one shelf *(default)*: at 3 to 11 s a page, several minutes. A longer shelf is read
 * up to here, and says so.
 */
export const MAX_OPEN_LIBRARY_SHELF_PAGES = 50;

export interface OpenLibrarySources {
  /** Every book on `shelf` of a public reading log. `user` is a username or the URL of the person's page. */
  shelf(user: string, shelf: string): Promise<OpenLibraryShelfResponse>;
}

export interface OpenLibrarySourcesOptions {
  /** The one that lookups and previews use, so that all keep to one queue. */
  readonly client: OpenLibraryClient;
}

export function createOpenLibrarySources(
  options: OpenLibrarySourcesOptions,
): OpenLibrarySources {
  /** One page of a shelf, or the failure as a Pile shows it (§4.7). */
  async function readPage(
    user: string,
    shelf: string,
    page: number,
  ): Promise<ShelfPage> {
    let body: object | typeof NOT_FOUND;
    try {
      body = await options.client.get(`people/${user}/books/${shelf}.json`, {
        page: String(page),
      });
    } catch (error) {
      if (error instanceof ForbiddenError)
        throw new SourceError(
          "This Open Library reading log is private. To share it, make it public in Open Library's privacy settings.",
          STATUS.notFound,
        );
      if (error instanceof UncachedError)
        throw new SourceError(
          "Open Library is busy or didn't answer. Try again in a few minutes.",
          STATUS.badGateway,
        );
      throw error;
    }
    if (body === NOT_FOUND)
      throw new SourceError(
        `Open Library has no user called "${user}". Check the username: it is in the address of their page, openlibrary.org/people/<username>.`,
        STATUS.notFound,
      );
    const answer = shelfPage(body);
    if (answer === undefined) throw unexpected();
    return answer;
  }

  return {
    async shelf(text, shelf) {
      if (text.trim() === "")
        throw new SourceError(
          "Enter an Open Library username or the URL of the person's page.",
          STATUS.badRequest,
        );
      const user = openLibraryUserOf(text);
      if (user === undefined)
        throw new SourceError(
          `"${text.trim().slice(0, 100)}" isn't an Open Library username or an openlibrary.org/people/ URL.`,
          STATUS.badRequest,
        );
      if (!isOpenLibraryShelf(shelf))
        throw new SourceError(
          `A shelf is one of ${openLibraryShelves.join(", ")}.`,
          STATUS.badRequest,
        );

      const first = await readPage(user, shelf, 1);
      // Only a shelf said to hold no book is empty: anything else would empty the Pile by mistake.
      if (first.entries === 0 && first.total > 0) throw unexpected();
      const books = new Map<string, OpenLibraryShelfBook>();
      const keep = (page: ShelfPage) => {
        // A book logged while the pages are read moves the others down, and one may come twice.
        for (const book of page.books)
          if (!books.has(book.workId)) books.set(book.workId, book);
      };
      keep(first);
      // The most Open Library said, so a book logged while the pages are read, which moves the others down,
      // doesn't leave the last one on a page that isn't read.
      let total = first.total;
      let complete = true;
      for (
        let number = 2;
        (number - 1) * OPEN_LIBRARY_SHELF_PAGE_SIZE < total;
        number++
      ) {
        if (number > MAX_OPEN_LIBRARY_SHELF_PAGES) {
          complete = false;
          break;
        }
        let page: ShelfPage;
        try {
          page = await readPage(user, shelf, number);
        } catch (error) {
          // What came is kept, and the web app only adds it (§6).
          if (!(error instanceof SourceError)) throw error;
          complete = false;
          break;
        }
        keep(page);
        // A page that should hold books is empty, or a book left the shelf meanwhile, which moved another
        // up to a page already read: some may be missing.
        if (page.entries === 0 || page.total < total) complete = false;
        if (page.entries === 0) break;
        total = Math.max(total, page.total);
      }
      // Fewer books than the shelf held at the start: a page came short, repeated another, or had an entry that
      // couldn't be read. What is missing may still be on the shelf.
      if (books.size < first.total) complete = false;
      const items = [...books.values()];
      return complete ? { items } : { items, total };
    },
  };
}

function unexpected(): SourceError {
  return new SourceError(
    "Open Library's answer wasn't what sortpile expects: it may have changed. Try again later.",
    STATUS.badGateway,
  );
}

/** One page of a shelf. */
export interface ShelfPage {
  /** `numFound`: how many books the whole shelf holds. */
  readonly total: number;
  /** How many entries the page holds, usable or not. */
  readonly entries: number;
  readonly books: readonly OpenLibraryShelfBook[];
}

/** A page's answer, or undefined when it isn't the measured shape. An entry without a work's id is left out of `books`. */
export function shelfPage(body: object): ShelfPage | undefined {
  const { numFound, reading_log_entries: entries } = body as {
    numFound?: unknown;
    reading_log_entries?: unknown;
  };
  if (
    typeof numFound !== "number" ||
    !Number.isSafeInteger(numFound) ||
    numFound < 0 ||
    !Array.isArray(entries)
  )
    return undefined;
  const books = (entries as unknown[]).flatMap((entry) => bookOf(entry) ?? []);
  if (entries.length > 0 && books.length === 0) return undefined;
  return { total: numFound, entries: entries.length, books };
}

function bookOf(entry: unknown): OpenLibraryShelfBook | undefined {
  const { work, logged_date } = (entry ?? {}) as {
    work?: unknown;
    logged_date?: unknown;
  };
  const { key, title, author_names, first_publish_year, cover_id } = (work ??
    {}) as {
    key?: unknown;
    title?: unknown;
    author_names?: unknown;
    first_publish_year?: unknown;
    cover_id?: unknown;
  };
  const workId = idIn(key, OPEN_LIBRARY_WORK_ID);
  if (workId === undefined) return undefined;
  const name = textIn(title);
  const authors = list(author_names);
  const imageUrl = coverUrl(cover_id);
  const loggedAt = loggedDate(logged_date);
  return {
    workId,
    ...(name === undefined ? {} : { title: name }),
    ...(authors.length === 0 ? {} : { authors }),
    ...(typeof first_publish_year === "number" &&
    Number.isInteger(first_publish_year) &&
    first_publish_year > 0
      ? { year: first_publish_year }
      : {}),
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(loggedAt === undefined ? {} : { loggedAt }),
  };
}

/** `2026/03/02, 10:00:00`, which names no time zone, read as UTC. */
function loggedDate(value: unknown): Timestamp | undefined {
  const match =
    typeof value === "string"
      ? /^(\d{4})\/(\d\d)\/(\d\d), (\d\d:\d\d:\d\d)$/.exec(value)
      : null;
  if (match === null) return undefined;
  const time = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}Z`);
  return Number.isNaN(time) ? undefined : time;
}
