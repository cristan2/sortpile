// Books by their ISBN, Goodreads book id, work or edition (SPEC §5.3, §5.5.4), from Open Library's API. The
// catalog match and the Open Library provider both ask through `BookLookup`, so that a local file made from
// Open Library's dumps could later answer before the API does.
import {
  BOOK_PREVIEW_MAX_AGE_MS,
  comparableTitle,
  OPEN_LIBRARY_EDITION_ID,
  OPEN_LIBRARY_WORK_ID,
  SITE_NAMES,
  type FetchedPreview,
} from "@sortpile/core";
import { FRESH_MS, UncachedError, type MetadataCache } from "../../cache.ts";
import { chunks } from "../../previews.ts";
import {
  NOT_FOUND,
  OverloadedError,
  type OpenLibraryClient,
} from "./client.ts";

/** Most ISBNs, ids or works in one search *(default, §12.4)*: 50 never failed in K1 §1. */
export const OPEN_LIBRARY_BATCH_SIZE = 50;
/**
 * The smallest batch a 503 leads to *(default)*: half of half the usual one, which K1 §1 saw answered in under
 * 2 s. A smaller one wouldn't help an Open Library that is down.
 */
export const OPEN_LIBRARY_MIN_BATCH_SIZE = 12;
/**
 * How long searches keep to smaller batches after a 503 *(default)*. A search that takes Open Library over
 * about 10 s answers 503, so the same batch asked again would only fail again.
 */
export const SMALLER_BATCHES_MS = 60 * 60 * 1000;
/**
 * Most works in one answer: a batch gives more works than it asks for, as an ISBN may have several, and any
 * past the limit would be missing without a word.
 */
export const OPEN_LIBRARY_MAX_WORKS = 1000;
/** Fewest ratings for a rating *(default)*. */
export const OPEN_LIBRARY_MIN_RATING_COUNT = 5;
/** `ratings_average` is out of 5; a Preview's rating is out of 100. */
const RATING_SCALE = 20;

/** Where Open Library serves covers: the cover's id and `COVER_SUFFIX` follow. */
export const OPEN_LIBRARY_COVER_URL = "https://covers.openlibrary.org/b/id/";
/** The medium size, 180 pixels wide, and an error rather than a blank image for an id it doesn't know. */
const COVER_SUFFIX = "-M.jpg?default=false";

/** A preview's fields and those the match rule compares (K1 §2, §5). */
const WORK_FIELDS =
  "key,title,author_key,author_name,cover_i,edition_count,first_publish_year,ratings_average,ratings_count";

/** A work as a search gives it. */
export interface Book {
  /** The work's id, `OL893414W`. */
  readonly workId: string;
  readonly preview: FetchedPreview;
}

/** An edition as its own page describes it. */
export interface Edition {
  /** The one work it names, missing when it names none or several. */
  readonly workId?: string;
  readonly title?: string;
  readonly imageUrl?: string;
}

/** For each id asked: the book, `null` for none, or why there is no answer this time. */
export type Books = ReadonlyMap<string, Book | null | Error>;

export interface BookLookup {
  /** The book of each ISBN-13, by the rule of §5.5.4. */
  byIsbn(isbns: readonly string[]): Promise<Books>;
  /** The book of each Goodreads book id, by the same rule. */
  byGoodreadsId(ids: readonly string[]): Promise<Books>;
  byWork(workIds: readonly string[]): Promise<Books>;
  /** What an edition's page says, from the cache or asked once; `null` when Open Library has no such edition. Throws an `UncachedError` for a passing failure. */
  edition(editionId: string): Promise<Edition | null>;
}

export interface BookLookupOptions {
  readonly client: OpenLibraryClient;
  /** Holds what editions' pages say, under `edition:openlibrary:` keys, which no §5.2 key starts with. */
  readonly editionCache: MetadataCache<Edition | null>;
  /** The clock in milliseconds, replaceable in tests. */
  readonly now?: () => number;
}

/**
 * The edition cache's `freshMsOf`: as long as a book's preview, but an edition Open Library doesn't have only
 * as long as any other row, since it gains books.
 */
export function editionFreshMs(edition: Edition | null): number {
  return edition === null ? FRESH_MS : BOOK_PREVIEW_MAX_AGE_MS;
}

/** What a search field asks by: how an id is written in the query, and where an answer holds it. */
interface SearchField {
  readonly name: string;
  readonly term: (id: string) => string;
  /** The answer's field that pairs a work with the ids asked for, when it isn't the work's own key. */
  readonly pairedBy?: "isbn" | "id_goodreads";
}

const BY_ISBN: SearchField = {
  name: "isbn",
  term: (isbn) => isbn,
  pairedBy: "isbn",
};
const BY_GOODREADS_ID: SearchField = {
  name: "id_goodreads",
  term: (id) => id,
  pairedBy: "id_goodreads",
};
const BY_WORK: SearchField = {
  name: "key",
  term: (workId) => `"/works/${workId}"`,
};

/** A work of an answer, with what the match rule compares. */
interface Work {
  readonly id: string;
  /** As `comparableTitle` gives it. Missing when the work has no title. */
  readonly title?: string;
  /** Its author keys, sorted, as one string; empty for a work with none. */
  readonly authors: string;
  readonly editions: number;
  /** Missing when the work has no title. */
  readonly preview?: FetchedPreview;
}

export function createBookLookup(options: BookLookupOptions): BookLookup {
  const { client, editionCache } = options;
  const now = options.now ?? Date.now;
  let smallerSize = OPEN_LIBRARY_BATCH_SIZE;
  let smallerUntil = 0;

  const batchSize = () =>
    now() < smallerUntil ? smallerSize : OPEN_LIBRARY_BATCH_SIZE;

  /** After a search of `asked` ids that was too much for Open Library: half of it from now on, for a while. */
  function useSmallerBatches(asked: number): void {
    if (asked <= OPEN_LIBRARY_MIN_BATCH_SIZE) return;
    smallerSize = Math.max(
      OPEN_LIBRARY_MIN_BATCH_SIZE,
      Math.min(batchSize(), Math.floor(asked / 2)),
    );
    smallerUntil = now() + SMALLER_BATCHES_MS;
  }

  /** The works of one batch of ids, by id. */
  async function searchBatch(
    field: SearchField,
    ids: readonly string[],
  ): Promise<Map<string, Work[]>> {
    let body: object | typeof NOT_FOUND;
    try {
      body = await client.get("search.json", {
        q: `${field.name}:(${ids.map(field.term).join(" OR ")})`,
        fields:
          field.pairedBy === undefined
            ? WORK_FIELDS
            : `${WORK_FIELDS},${field.pairedBy}`,
        limit: String(OPEN_LIBRARY_MAX_WORKS),
      });
    } catch (error) {
      if (error instanceof OverloadedError) useSmallerBatches(ids.length);
      throw error;
    }
    const { docs, numFound } = (body === NOT_FOUND ? {} : body) as {
      docs?: unknown;
      numFound?: unknown;
    };
    if (!Array.isArray(docs))
      throw new UncachedError(
        "Open Library gave no list of books. Ask again later",
      );
    if (typeof numFound === "number" && numFound > docs.length) {
      useSmallerBatches(ids.length);
      throw new UncachedError(
        "Open Library gave only some of the books. Ask again later",
      );
    }
    const works = new Map<string, Work[]>(ids.map((id) => [id, []]));
    const fetchedAt = now();
    for (const doc of docs as unknown[]) {
      const raw = (typeof doc === "object" && doc !== null ? doc : {}) as Doc;
      const work = workOf(raw, fetchedAt);
      if (work === undefined) continue;
      const paired =
        field.pairedBy === undefined ? [work.id] : list(raw[field.pairedBy]);
      // A set: an edition's id may be listed several times.
      for (const id of new Set(paired)) works.get(id)?.push(work);
    }
    return works;
  }

  /** The book of each id, asked for in batches. Never rejects: a batch that failed gives its ids the error. */
  async function search(
    field: SearchField,
    ids: readonly string[],
  ): Promise<Books> {
    const books = new Map<string, Book | null | Error>();
    await Promise.all(
      chunks([...new Set(ids)], batchSize()).map(async (batch) => {
        try {
          for (const [id, works] of await searchBatch(field, batch))
            books.set(id, theOneBook(works));
        } catch (error) {
          const failure =
            error instanceof Error ? error : new Error(String(error));
          for (const id of batch) books.set(id, failure);
        }
      }),
    );
    return books;
  }

  return {
    byIsbn: (isbns) => search(BY_ISBN, isbns),
    byGoodreadsId: (ids) => search(BY_GOODREADS_ID, ids),
    byWork: (workIds) => search(BY_WORK, workIds),
    async edition(editionId) {
      const entry = await editionCache.getOrFetch(
        `edition:openlibrary:${editionId}`,
        async () => {
          const body = await client.get(`books/${editionId}.json`);
          return body === NOT_FOUND ? null : editionOf(body, editionId);
        },
      );
      if (entry.ok) return entry.preview;
      throw entry.uncached === true
        ? new UncachedError(entry.error)
        : new Error(entry.error);
    },
  };
}

/** The parts of a search's work that are read. Everything may be missing. */
interface Doc {
  readonly key?: unknown;
  readonly title?: unknown;
  readonly author_key?: unknown;
  readonly author_name?: unknown;
  readonly cover_i?: unknown;
  readonly edition_count?: unknown;
  readonly first_publish_year?: unknown;
  readonly ratings_average?: unknown;
  readonly ratings_count?: unknown;
  readonly isbn?: unknown;
  readonly id_goodreads?: unknown;
}

/**
 * The book an id stands for, by §5.5.4's rule: its only work, or, of several that all have the same title and
 * the same authors, at least one, the one with the most editions, and on a tie the lowest work number.
 * Otherwise none: an id of different books, such as a boxed set's ISBN, names no one of them.
 */
function theOneBook(works: readonly Work[]): Book | null {
  const [first, ...others] = works;
  if (first === undefined) return null;
  if (
    others.length > 0 &&
    (first.title === undefined ||
      first.authors === "" ||
      others.some(
        (work) => work.title !== first.title || work.authors !== first.authors,
      ))
  )
    return null;
  const best = works.reduce((a, b) =>
    b.editions > a.editions ||
    (b.editions === a.editions && workNumber(b.id) < workNumber(a.id))
      ? b
      : a,
  );
  return best.preview === undefined
    ? null
    : { workId: best.id, preview: best.preview };
}

/** The number in a work's id: 893414 in `OL893414W`. */
function workNumber(workId: string): number {
  return Number(workId.slice("OL".length, -1));
}

function workOf(doc: Doc, fetchedAt: number): Work | undefined {
  const id = idIn(doc.key, OPEN_LIBRARY_WORK_ID);
  if (id === undefined) return undefined;
  const title = textIn(doc.title);
  return {
    id,
    authors: [...new Set(list(doc.author_key))].sort().join(" "),
    editions: typeof doc.edition_count === "number" ? doc.edition_count : 0,
    ...(title === undefined
      ? {}
      : {
          title: comparableTitle(title),
          preview: previewOf(doc, title, fetchedAt),
        }),
  };
}

function previewOf(doc: Doc, title: string, fetchedAt: number): FetchedPreview {
  const authors = list(doc.author_name);
  const imageUrl = coverUrl(doc.cover_i);
  const rated =
    typeof doc.ratings_average === "number" &&
    typeof doc.ratings_count === "number" &&
    doc.ratings_count >= OPEN_LIBRARY_MIN_RATING_COUNT;
  const year = doc.first_publish_year;
  return {
    title,
    site: SITE_NAMES.openlibrary,
    ...(authors.length === 0 ? {} : { authors }),
    ...(imageUrl === undefined ? {} : { imageUrl }),
    ...(rated
      ? { rating: Math.round((doc.ratings_average as number) * RATING_SCALE) }
      : {}),
    ...(typeof year === "number" && Number.isInteger(year) && year > 0
      ? { releaseDate: String(year) }
      : {}),
    fetchedAt,
  };
}

/** What an edition's page says. One that is no edition any more, such as a redirect, counts as unknown. */
function editionOf(body: object, editionId: string): Edition | null {
  const { key, title, works, covers } = body as {
    key?: unknown;
    title?: unknown;
    works?: unknown;
    covers?: unknown;
  };
  const name = textIn(title);
  if (
    idIn(key, OPEN_LIBRARY_EDITION_ID) !== editionId ||
    (name === undefined && !Array.isArray(works))
  )
    return null;
  const [workId, ...others] = (Array.isArray(works) ? works : []).flatMap(
    (work: { key?: unknown } | null) =>
      idIn(work?.key, OPEN_LIBRARY_WORK_ID) ?? [],
  );
  const imageUrl = (Array.isArray(covers) ? covers : [])
    .map(coverUrl)
    .find((url) => url !== undefined);
  return {
    ...(workId === undefined || others.length > 0 ? {} : { workId }),
    ...(name === undefined ? {} : { title: name }),
    ...(imageUrl === undefined ? {} : { imageUrl }),
  };
}

/** The id at the end of an Open Library key such as `/works/OL893414W`. */
export function idIn(key: unknown, form: RegExp): string | undefined {
  const id = typeof key === "string" ? key.split("/").at(-1) : undefined;
  return id !== undefined && form.test(id) ? id : undefined;
}

/** The address of a cover. Open Library writes -1 for a cover that was taken away. */
export function coverUrl(id: unknown): string | undefined {
  return typeof id === "number" && Number.isInteger(id) && id > 0
    ? `${OPEN_LIBRARY_COVER_URL}${id}${COVER_SUFFIX}`
    : undefined;
}

export function textIn(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The strings of a list, or none for anything else. */
export function list(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v !== "")
    : [];
}
