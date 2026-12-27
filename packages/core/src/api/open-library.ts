// The shapes of the Open Library reading log endpoint (SPEC §6, §12.2), shared by the web app and the server.
import type { Timestamp } from "../model/types.ts";

export const OPEN_LIBRARY_SHELF_PATH = "/api/openlibrary/shelf";

/** The shelves of a reading log, as Open Library's addresses write them (measurements/K1.md §6). */
export const openLibraryShelves = [
  "want-to-read",
  "currently-reading",
  "already-read",
] as const;
export type OpenLibraryShelf = (typeof openLibraryShelves)[number];

export function isOpenLibraryShelf(text: string): text is OpenLibraryShelf {
  return (openLibraryShelves as readonly string[]).includes(text);
}

/** An Open Library username: letters, digits, `_` and `-`. Checked before any request. */
export const OPEN_LIBRARY_USERNAME = /^[A-Za-z0-9_-]{1,64}$/;

/** One book of a shelf. */
export interface OpenLibraryShelfBook {
  /** The work's id, `OL893414W`. */
  readonly workId: string;
  readonly title?: string;
  readonly authors?: readonly string[];
  /** The year it was first published. */
  readonly year?: number;
  /** Its cover, an `https` URL. */
  readonly imageUrl?: string;
  /** When the user put it on the shelf. */
  readonly loggedAt?: Timestamp;
}

/** `GET /api/openlibrary/shelf?user=&shelf=`: every page's books, newest logged first. */
export interface OpenLibraryShelfResponse {
  readonly items: readonly OpenLibraryShelfBook[];
  /** How many books Open Library says the shelf holds, set only when some of them didn't come (§6). */
  readonly total?: number;
}

/** A person's page, `openlibrary.org/people/<name>`, with any page after it. */
const PEOPLE_URL = /openlibrary\.org\/people\/([^/?#]+)/i;

/**
 * The username a text names: that of a person's page, or the text itself, trimmed. Undefined when that isn't
 * an Open Library username.
 */
export function openLibraryUserOf(text: string): string | undefined {
  const trimmed = text.trim();
  const name = PEOPLE_URL.exec(trimmed)?.[1] ?? trimmed;
  return OPEN_LIBRARY_USERNAME.test(name) ? name : undefined;
}

/** A shelf's page, `https://openlibrary.org/people/<user>/books/<shelf>`. */
export function openLibraryShelfUrl(user: string, shelf: string): string {
  return `https://openlibrary.org/people/${encodeURIComponent(user)}/books/${encodeURIComponent(shelf)}`;
}

/**
 * The shelf that the path of an openlibrary.org link names (§16.2.2), its segments in lower case: a shelf's
 * page its own, a person's page or their books' page Want to Read. Undefined for any other page.
 */
export function openLibraryShelfOfPath(
  segments: readonly string[],
): OpenLibraryShelf | undefined {
  const [people, user, books, shelf = "want-to-read", ...rest] = segments;
  return people === "people" &&
    user !== undefined &&
    OPEN_LIBRARY_USERNAME.test(user) &&
    (books === undefined || books === "books") &&
    rest.length === 0 &&
    isOpenLibraryShelf(shelf)
    ? shelf
    : undefined;
}
