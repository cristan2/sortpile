// The Open Library client, book lookup and provider together (SPEC §5.3, §5.5.4, §12.4), on recorded answers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askedIds,
  fakeOpenLibrary,
  type FakeOpenLibrary,
} from "../../../test/fake-open-library.ts";
import { MetadataCache, UncachedError } from "../../cache.ts";
import { USER_AGENT } from "../../net/safe-fetch.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "../../queue.ts";
import {
  createBookLookup,
  editionFreshMs,
  OPEN_LIBRARY_BATCH_SIZE,
  OPEN_LIBRARY_MIN_BATCH_SIZE,
  SMALLER_BATCHES_MS,
  type Edition,
} from "./books.ts";
import { createOpenLibraryClient } from "./client.ts";
import {
  createOpenLibraryProvider,
  NO_ONE_BOOK,
  NO_SUCH_BOOK,
} from "./provider.ts";

const DUNE = "9780441013593";
const FAHRENHEIT = "9781451673319";
const BOXED_SET = "9780852291634";
const HOBBIT = ["9780261102217", "9781782010333"] as const;

const { minIntervalMs } = PROVIDER_LIMITS.openlibrary;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(fake: FakeOpenLibrary = fakeOpenLibrary()) {
  const books = createBookLookup({
    client: createOpenLibraryClient({
      queues: new ProviderQueues(),
      fetch: fake.fetch,
    }),
    editionCache: new MetadataCache<Edition | null>({
      path: ":memory:",
      freshMsOf: editionFreshMs,
    }),
  });
  return { books, provider: createOpenLibraryProvider({ books }), fake };
}

/** What `work` gives, the queue's intervals let pass. */
async function settled<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const finished = work.finally(() => (done = true));
  finished.catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(minIntervalMs);
  return finished;
}

/** Made-up ISBNs, as many as asked. */
const isbns = (count: number) =>
  Array.from({ length: count }, (_, i) => String(9_790_000_000_000 + i));

/** A made-up work holding `isbn`. */
const work = (id: number, fields: object = {}) => ({
  key: `/works/OL${id}W`,
  title: "A book",
  author_key: ["OL1A"],
  author_name: ["Ana"],
  edition_count: 1,
  isbn: ["9790000000001"],
  ...fields,
});

/** The work id matched for `work`'s ISBN among `docs`. */
async function matched(...docs: object[]): Promise<string | undefined> {
  const { books } = setup(fakeOpenLibrary({ docs: docs as never }));
  const book = (await settled(books.byIsbn(["9790000000001"]))).get(
    "9790000000001",
  );
  if (book instanceof Error) throw book;
  return book?.workId;
}

describe("the book of an ISBN", () => {
  it("is its work with the preview's fields, all from one request", async () => {
    const { books, fake } = setup();
    const found = await settled(books.byIsbn([DUNE, ...HOBBIT]));
    expect(found.get(DUNE)).toEqual({
      workId: "OL893414W",
      preview: {
        title: "Dune",
        site: "Open Library",
        authors: ["Frank Herbert"],
        imageUrl:
          "https://covers.openlibrary.org/b/id/11481354-M.jpg?default=false",
        rating: 87,
        releaseDate: "1965",
        fetchedAt: expect.any(Number) as number,
      },
    });
    for (const isbn of HOBBIT)
      expect(found.get(isbn)).toMatchObject({ workId: "OL27482W" });
    expect(fake.calls).toHaveLength(1);
    expect(fake.userAgents).toEqual([USER_AGENT]);
  });

  it("is the one with the most editions when one book is recorded more than once", async () => {
    const { books } = setup();
    const found = await settled(books.byIsbn([FAHRENHEIT]));
    expect(found.get(FAHRENHEIT)).toMatchObject({ workId: "OL103123W" });
    expect(await matched(work(20), work(3))).toBe("OL3W");
  });

  it("is none for different books, books with no author, and an unknown ISBN", async () => {
    const { books } = setup();
    const found = await settled(books.byIsbn([BOXED_SET, "9780000000019"]));
    expect([...found.values()]).toEqual([null, null]);
    expect(await matched(work(1), work(2, { title: "B" }))).toBeUndefined();
    expect(
      await matched(work(1), work(2, { author_key: ["OL1A", "OL2A"] })),
    ).toBeUndefined();
    const nobody = { author_key: undefined };
    expect(await matched(work(1, nobody), work(2, nobody))).toBeUndefined();
  });

  it("has no rating from fewer than 5 ratings, and no cover without an id", async () => {
    const { books } = setup(
      fakeOpenLibrary({
        docs: [work(1, { ratings_average: 5, ratings_count: 4, cover_i: -1 })],
      }),
    );
    const found = await settled(books.byIsbn(["9790000000001"]));
    const book = found.get("9790000000001");
    expect(book).toMatchObject({ workId: "OL1W" });
    expect(book).not.toHaveProperty("preview.rating");
    expect(book).not.toHaveProperty("preview.imageUrl");
  });
});

it("finds a book by its Goodreads book id, by the same rule", async () => {
  const { books } = setup();
  const found = await settled(books.byGoodreadsId(["104", "999999999999"]));
  expect(found.get("104")).toMatchObject({ workId: "OL893414W" });
  expect(found.get("999999999999")).toBeNull();
});

describe("the requests", () => {
  it("ask for many books at once, and start no closer than a second apart", async () => {
    const starts: number[] = [];
    const fake = fakeOpenLibrary({
      override: () => {
        starts.push(Date.now());
        return undefined;
      },
    });
    const { books } = setup(fake);
    await settled(books.byIsbn(isbns(2 * OPEN_LIBRARY_BATCH_SIZE + 1)));
    expect(fake.calls.map((url) => askedIds(url).length)).toEqual([50, 50, 1]);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(1000);
    expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(1000);
  });

  it("wait out a 503's Retry-After, then ask in halves for a while", async () => {
    let down = true;
    const fake = fakeOpenLibrary({
      override: () =>
        down
          ? new Response("{}", {
              status: 503,
              headers: { "retry-after": "30" },
            })
          : undefined,
    });
    const { books } = setup(fake);
    const asked = isbns(OPEN_LIBRARY_BATCH_SIZE);
    const failed = await settled(books.byIsbn(asked));
    expect([...failed.values()].every((b) => b instanceof UncachedError)).toBe(
      true,
    );
    // Nothing is sent before the time is over.
    await settled(books.byIsbn(asked));
    expect(fake.calls).toHaveLength(1);

    down = false;
    await vi.advanceTimersByTimeAsync(30_000);
    await settled(books.byIsbn(asked));
    expect(fake.calls.slice(1).map((url) => askedIds(url).length)).toEqual([
      25, 25,
    ]);
    await vi.advanceTimersByTimeAsync(SMALLER_BATCHES_MS);
    await settled(books.byIsbn(asked));
    expect(askedIds(fake.calls.at(-1)!)).toHaveLength(OPEN_LIBRARY_BATCH_SIZE);
  });

  it("never get smaller than the smallest batch, however long Open Library is down", async () => {
    const fake = fakeOpenLibrary({
      override: () => new Response("", { status: 503 }),
    });
    const { books } = setup(fake);
    for (let i = 0; i < 6; i++) {
      await settled(books.byIsbn(isbns(OPEN_LIBRARY_BATCH_SIZE)));
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(fake.calls.map((url) => askedIds(url).length)).toEqual([
      50,
      25,
      ...Array<number>(4).fill(OPEN_LIBRARY_MIN_BATCH_SIZE),
    ]);
  });

  it.each([
    ["no answer", () => Promise.reject(new Error("reset"))],
    ["an error", async () => new Response("", { status: 500 })],
    ["no JSON", async () => new Response("<html>")],
    ["no list", async () => Response.json({})],
    [
      "only some of the works",
      async () => Response.json({ numFound: 2, docs: [work(1)] }),
    ],
  ])("give a passing failure for %s", async (_, fetch) => {
    const { books } = setup({ calls: [], userAgents: [], fetch });
    const found = await settled(books.byIsbn([DUNE]));
    expect(found.get(DUNE)).toBeInstanceOf(UncachedError);
  });
});

describe("the Open Library provider", () => {
  it("previews a work, an edition with its own title and cover, and an ISBN", async () => {
    const fake = fakeOpenLibrary({
      override: (url) =>
        url.pathname === "/books/OL5M.json"
          ? Response.json({
              key: "/books/OL5M",
              title: "Duna",
              works: [{ key: "/works/OL893414W" }],
              covers: [-1, 7],
            })
          : undefined,
    });
    const { provider } = setup(fake);
    const previews = await settled(
      provider.fetchMany([
        "openlibrary:work:OL893414W",
        "openlibrary:edition:OL5M",
        `openlibrary:isbn:${DUNE}`,
      ]),
    );
    const dune = { title: "Dune", authors: ["Frank Herbert"], rating: 87 };
    expect(previews.get("openlibrary:work:OL893414W")).toMatchObject(dune);
    expect(previews.get(`openlibrary:isbn:${DUNE}`)).toMatchObject(dune);
    expect(previews.get("openlibrary:edition:OL5M")).toMatchObject({
      ...dune,
      title: "Duna",
      imageUrl: "https://covers.openlibrary.org/b/id/7-M.jpg?default=false",
    });
    expect(fake.calls).toHaveLength(3);
  });

  it("says when Open Library has no such book", async () => {
    const { provider } = setup();
    const keys = [
      "openlibrary:work:OL999999999W",
      "openlibrary:edition:OL9M",
      `openlibrary:isbn:${BOXED_SET}`,
    ];
    const previews = await settled(provider.fetchMany(keys));
    expect(keys.map((key) => previews.get(key))).toEqual([
      new Error(NO_SUCH_BOOK),
      new Error(NO_SUCH_BOOK),
      new Error(NO_ONE_BOOK),
    ]);
  });

  it("shows what an edition's page says when its work isn't found, but not while the search fails", async () => {
    const key = "openlibrary:edition:OL17952222M";
    const searchAnswers = (answer: () => Response) =>
      setup(
        fakeOpenLibrary({
          override: (url) =>
            url.pathname === "/search.json" ? answer() : undefined,
        }),
      ).provider;
    const none = searchAnswers(() => Response.json({ numFound: 0, docs: [] }));
    expect((await settled(none.fetchMany([key]))).get(key)).toMatchObject({
      title: "Dune",
      site: "Open Library",
    });
    const down = searchAnswers(() => new Response("", { status: 503 }));
    expect((await settled(down.fetchMany([key]))).get(key)).toBeInstanceOf(
      UncachedError,
    );
  });

  it("asks for an edition's page once", async () => {
    const { books, fake } = setup();
    const [first, second] = await settled(
      Promise.all([books.edition("OL17952222M"), books.edition("OL17952222M")]),
    );
    expect(first).toMatchObject({ workId: "OL893414W" });
    expect(second).toEqual(first);
    await settled(books.edition("OL17952222M"));
    expect(fake.calls).toHaveLength(1);
  });
});
