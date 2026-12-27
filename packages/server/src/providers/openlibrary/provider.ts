// The Open Library provider: book previews for the pages of its works, editions and ISBNs (SPEC §5.3).
import {
  isOpenLibraryKey,
  OPEN_LIBRARY_EDITION_KEY_PREFIX,
  OPEN_LIBRARY_ISBN_KEY_PREFIX,
  OPEN_LIBRARY_WORK_KEY_PREFIX,
  SITE_NAMES,
  type FetchedPreview,
} from "@sortpile/core";
import type { Provider } from "../provider.ts";
import {
  OPEN_LIBRARY_BATCH_SIZE,
  type Book,
  type BookLookup,
  type Edition,
} from "./books.ts";

/** The answer for a page Open Library doesn't have. It is cached, like any fact about the book. */
export const NO_SUCH_BOOK = "Open Library has no book at this address";
/** The answer for an ISBN page whose ISBN gives no match by §5.5.4's rule. */
export const NO_ONE_BOOK =
  "Open Library has no book with this ISBN, or several different ones";

export interface OpenLibraryProviderOptions {
  readonly books: BookLookup;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

export function createOpenLibraryProvider({
  books,
  now = Date.now,
}: OpenLibraryProviderOptions): Provider {
  return {
    name: "openlibrary",
    queuesRequests: true,
    maxBatch: OPEN_LIBRARY_BATCH_SIZE,
    handles: isOpenLibraryKey,
    async fetchMany(keys) {
      const idsAfter = (prefix: string) =>
        keys.flatMap((key) =>
          key.startsWith(prefix) ? [key.slice(prefix.length)] : [],
        );
      const workIds = idsAfter(OPEN_LIBRARY_WORK_KEY_PREFIX);
      const isbns = idsAfter(OPEN_LIBRARY_ISBN_KEY_PREFIX);
      const editions = new Map<string, Edition | null | Error>();
      const [byIsbn] = await Promise.all([
        books.byIsbn(isbns),
        ...idsAfter(OPEN_LIBRARY_EDITION_KEY_PREFIX).map(async (id) => {
          editions.set(
            id,
            await books
              .edition(id)
              .catch((error: unknown) =>
                error instanceof Error ? error : new Error(String(error)),
              ),
          );
        }),
      ]);
      const works = await books.byWork([
        ...workIds,
        ...[...editions.values()].flatMap((edition) =>
          edition === null || edition instanceof Error
            ? []
            : (edition.workId ?? []),
        ),
      ]);

      const results = new Map<string, FetchedPreview | Error>();
      for (const id of workIds)
        results.set(
          OPEN_LIBRARY_WORK_KEY_PREFIX + id,
          previewOf(works.get(id), NO_SUCH_BOOK),
        );
      for (const isbn of isbns)
        results.set(
          OPEN_LIBRARY_ISBN_KEY_PREFIX + isbn,
          previewOf(byIsbn.get(isbn), NO_ONE_BOOK),
        );
      for (const [id, edition] of editions)
        results.set(
          OPEN_LIBRARY_EDITION_KEY_PREFIX + id,
          edition instanceof Error
            ? edition
            : editionPreview(
                edition,
                works.get(edition?.workId ?? "") ?? null,
                now(),
              ),
        );
      return results;
    },
  };
}

function previewOf(
  book: Book | null | Error | undefined,
  none: string,
): FetchedPreview | Error {
  if (book instanceof Error) return book;
  return book?.preview ?? new Error(none);
}

/**
 * An edition's preview: its work's, with the edition's own title and cover, since a work's title is often in
 * the original language (K1 §5). An edition whose work isn't found shows what its page alone says.
 */
function editionPreview(
  edition: Edition | null,
  work: Book | null | Error,
  fetchedAt: number,
): FetchedPreview | Error {
  if (edition === null) return new Error(NO_SUCH_BOOK);
  if (work instanceof Error) return work;
  const title = edition.title ?? work?.preview.title;
  if (title === undefined) return new Error(NO_SUCH_BOOK);
  return {
    site: SITE_NAMES.openlibrary,
    fetchedAt,
    ...work?.preview,
    title,
    ...(edition.imageUrl === undefined ? {} : { imageUrl: edition.imageUrl }),
  };
}
