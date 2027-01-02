// The Open Library reading log Source (§6, K5): a public shelf's books, through the sortpile server.
import {
  isOpenLibraryShelf,
  OPEN_LIBRARY_SHELF_PATH,
  openLibraryEntry,
  openLibraryShelves,
  openLibraryUserOf,
  SITE_NAMES,
  type OpenLibraryShelf,
  type OpenLibraryShelfBook,
  type OpenLibraryShelfResponse,
  type Source,
  type SourceRow,
} from "@sortpile/core";
import {
  REFRESHES_BY_FETCH,
  PartialFetchError,
  type ResolvedConfig,
  type SourceAdapter,
} from "./adapter.ts";
import { getJson } from "./steamProfile.ts";

/** The config key of the Open Library username. */
export const OPEN_LIBRARY_USER_KEY = "user";
/** The config key of the shelf, as `openLibraryShelves` writes it. */
export const OPEN_LIBRARY_SHELF_KEY = "shelf";

const LABEL = "Open Library reading log";

/** The shelves as Open Library's site names them. */
const SHELF_NAMES: Readonly<Record<OpenLibraryShelf, string>> = {
  "want-to-read": "Want to Read",
  "currently-reading": "Currently Reading",
  "already-read": "Already Read",
};

/** "Open Library Want to Read: ana", or without what isn't known yet. */
function sourceName(config: Source["config"]): string {
  const shelf = config[OPEN_LIBRARY_SHELF_KEY] ?? "";
  const user = openLibraryUserOf(config[OPEN_LIBRARY_USER_KEY] ?? "");
  const prefix = isOpenLibraryShelf(shelf)
    ? `Open Library ${SHELF_NAMES[shelf]}`
    : LABEL;
  return user === undefined ? prefix : `${prefix}: ${user}`;
}

/**
 * The rows of a shelf, in delivery order with no rank. A book's Target URL is its work's page, which names its
 * catalog entry, and what the shelf says of it shows until the page's own preview comes.
 */
export function shelfRows(books: readonly OpenLibraryShelfBook[]): SourceRow[] {
  return books.map(
    ({ workId, title, authors, year, imageUrl, loggedAt }): SourceRow => ({
      targetUrl: openLibraryEntry(workId).url,
      ...(title === undefined
        ? {}
        : {
            fallbackPreview: {
              title,
              site: SITE_NAMES.openlibrary,
              ...(authors === undefined ? {} : { authors }),
              ...(imageUrl === undefined ? {} : { imageUrl }),
              ...(year === undefined ? {} : { releaseDate: String(year) }),
            },
          }),
      ...(loggedAt === undefined ? {} : { addedToSourceAt: loggedAt }),
    }),
  );
}

/** What the Pile header says when some of the shelf's books didn't come (§6). */
export function partialShelfMessage(delivered: number, total: number): string {
  return `Open Library returned only ${delivered} of ${total} books on this shelf. Refresh to try again.`;
}

/** The fields as typed, read locally: the server says whether the person exists. */
function resolve(config: Source["config"]): Promise<ResolvedConfig> {
  const text = config[OPEN_LIBRARY_USER_KEY] ?? "";
  const user = openLibraryUserOf(text);
  if (user === undefined)
    return Promise.reject(
      new Error(
        text.trim() === ""
          ? "Enter an Open Library username or the URL of the person's page."
          : `"${text.trim()}" isn't an Open Library username or an openlibrary.org/people/ URL.`,
      ),
    );
  const resolved = { ...config, [OPEN_LIBRARY_USER_KEY]: user };
  return Promise.resolve({ config: resolved, name: sourceName(resolved) });
}

/**
 * The `openlibrary-shelf` Source (§6). When some of the shelf didn't come, the fetch rejects with a
 * `PartialFetchError` that carries the rest. An empty shelf gives no rows, which empties its Pile. `fetchFn` is
 * replaceable in tests.
 */
export function createOpenLibraryAdapter(
  fetchFn: typeof fetch = (...args) => fetch(...args),
): SourceAdapter {
  return {
    kind: "openlibrary-shelf",
    label: LABEL,
    about: "Copies the books on the shelves of a public reading log.",
    refreshes: REFRESHES_BY_FETCH,
    itemType: "book",
    fields: [
      {
        key: OPEN_LIBRARY_USER_KEY,
        label: "Open Library username",
        placeholder: "username or openlibrary.org/people/ URL",
      },
      {
        key: OPEN_LIBRARY_SHELF_KEY,
        label: "Shelf",
        options: openLibraryShelves.map((value) => ({
          value,
          label: SHELF_NAMES[value],
        })),
      },
    ],
    defaultName: sourceName,
    resolve,
    async fetch(config) {
      const { items, total } = await getJson<OpenLibraryShelfResponse>(
        fetchFn,
        OPEN_LIBRARY_SHELF_PATH,
        {
          user: config[OPEN_LIBRARY_USER_KEY] ?? "",
          shelf: config[OPEN_LIBRARY_SHELF_KEY] ?? "",
        },
      );
      const rows = shelfRows(items);
      if (total !== undefined)
        throw new PartialFetchError(
          partialShelfMessage(rows.length, total),
          rows,
        );
      return rows;
    },
  };
}

export const openLibraryAdapter = createOpenLibraryAdapter();
