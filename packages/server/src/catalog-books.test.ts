// Books in `POST /api/catalog/match` (SPEC §5.5.4, §12.2), on recorded answers of Open Library.
import type { CatalogQuery, FetchedPreview } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  fakeOpenLibrary,
  type FakeOpenLibrary,
} from "../test/fake-open-library.ts";
import { offlineLookups } from "../test/offline-lookups.ts";
import { MetadataCache } from "./cache.ts";
import {
  matchCatalog,
  parseCatalogMatchRequest,
  type CachedMatch,
  type CatalogServices,
} from "./catalog.ts";
import { lookUpPreviews } from "./previews.ts";
import { createIgdbClient } from "./providers/igdb/client.ts";
import {
  createBookLookup,
  type Edition,
} from "./providers/openlibrary/books.ts";
import { createOpenLibraryClient } from "./providers/openlibrary/client.ts";
import { createOpenLibraryProvider } from "./providers/openlibrary/provider.ts";
import { createTmdbClient } from "./providers/tmdb/client.ts";
import { PROVIDER_LIMITS, ProviderQueues } from "./queue.ts";

const DUNE = {
  catalog: "openlibrary",
  id: "OL893414W",
  url: "https://openlibrary.org/works/OL893414W",
};

function setup(fake: FakeOpenLibrary = fakeOpenLibrary()) {
  const queues = new ProviderQueues({
    ...PROVIDER_LIMITS,
    openlibrary: { concurrency: 1, minIntervalMs: 0 },
  });
  const books = createBookLookup({
    client: createOpenLibraryClient({ queues, fetch: fake.fetch }),
    editionCache: new MetadataCache<Edition | null>({ path: ":memory:" }),
  });
  const services: CatalogServices = {
    ...offlineLookups,
    books,
    cache: new MetadataCache<FetchedPreview>({ path: ":memory:" }),
    matchCache: new MetadataCache<CachedMatch>({ path: ":memory:" }),
    queues,
    tmdb: createTmdbClient({ env: {} }),
    igdb: createIgdbClient({ env: {} }),
  };
  /** The matches of a request, through its parsing. */
  const match = (...queries: unknown[]) => {
    const request = parseCatalogMatchRequest({ queries });
    if ("error" in request) throw new Error(request.error);
    return matchCatalog(request.queries, services);
  };
  return { services, books, queues, fake, match };
}

describe("matchCatalog: books", () => {
  it("gives both forms of an ISBN, a Goodreads id, an edition and a work the same entry", async () => {
    const { match, fake } = setup();
    expect(
      await match(
        { isbn: "0-441-01359-7" },
        { isbn: "9780441013593" },
        { goodreadsId: "104" },
        { openLibraryId: "OL17952222M" },
        { openLibraryId: "OL893414W" },
      ),
    ).toEqual(Array(5).fill(DUNE));
    // One search by ISBN, one by Goodreads id, the edition's page; a work names itself.
    expect(fake.calls).toHaveLength(3);
  });

  it("brings the preview with the match, and answers both from the caches after", async () => {
    const { match, fake, services, books, queues } = setup();
    await match({ isbn: "9780441013593" }, { isbn: "9780852291634" });
    await match({ isbn: "9780441013593" }, { isbn: "9780852291634" });
    const previews = await lookUpPreviews([DUNE.url], {
      cache: services.cache,
      queues,
      providers: [createOpenLibraryProvider({ books })],
    });
    expect(previews[DUNE.url]).toMatchObject({
      title: "Dune",
      authors: ["Frank Herbert"],
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("asks by the Goodreads id only when the ISBN gives no match", async () => {
    const { match, fake } = setup();
    expect(
      await match(
        { isbn: "9780852291634", goodreadsId: "104" },
        { isbn: "9780441013593", goodreadsId: "5907" },
        { isbn: "9780852291634", goodreadsId: "999999999999" },
        { isbn: "9780852291634" },
      ),
    ).toEqual([DUNE, DUNE, null, null]);
    expect(fake.calls.map((url) => url.searchParams.get("q"))).toEqual([
      "isbn:(9780852291634 OR 9780441013593)",
      "id_goodreads:(104 OR 999999999999)",
    ]);
  });

  it("asks again later when Open Library is down, without caching it or trying the Goodreads id", async () => {
    let down = true;
    const fake = fakeOpenLibrary({
      override: () => (down ? new Response("", { status: 500 }) : undefined),
    });
    const { match } = setup(fake);
    const query = { isbn: "9780441013593", goodreadsId: "104" };
    expect(await match(query, { openLibraryId: "OL17952222M" })).toMatchObject([
      { retryLater: true },
      { retryLater: true },
    ]);
    expect(fake.calls).toHaveLength(2);
    down = false;
    expect(await match(query)).toEqual([DUNE]);
  });
});

describe("parseCatalogMatchRequest: books", () => {
  it("reads an ISBN as an ISBN-13", () => {
    expect(
      parseCatalogMatchRequest({
        queries: [{ isbn: "057501864X", goodreadsId: "104" }],
      }),
    ).toEqual({ queries: [{ isbn: "9780575018648", goodreadsId: "104" }] });
  });

  it.each([
    [{ isbn: "9780441013594" }],
    [{ isbn: 9780441013593 }],
    [{ isbn: "9780441013594", goodreadsId: "104" }],
    [{ goodreadsId: "104.Dune" }],
    [{ isbn: "9780441013593", title: "Dune" }],
    [{ openLibraryId: "OL79034A" }],
    [{ openLibraryId: "OL893414W", isbn: "9780441013593" }],
  ])("refuses %j", (query) => {
    expect(
      parseCatalogMatchRequest({ queries: [query as unknown as CatalogQuery] }),
    ).toHaveProperty("error");
  });
});
