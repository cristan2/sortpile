import { normalizeUrl, type OpenLibraryShelfBook } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { PartialFetchError } from "./adapter.ts";
import {
  createOpenLibraryAdapter,
  OPEN_LIBRARY_SHELF_KEY,
  OPEN_LIBRARY_USER_KEY,
  shelfRows,
} from "./openLibrary.ts";

const COVER = "https://covers.openlibrary.org/b/id/1-M.jpg?default=false";
const BOOKS: OpenLibraryShelfBook[] = [
  {
    workId: "OL893414W",
    title: "Dune",
    authors: ["Frank Herbert"],
    year: 1965,
    imageUrl: COVER,
    loggedAt: 5,
  },
  { workId: "OL2W" },
];
const CONFIG = {
  [OPEN_LIBRARY_USER_KEY]: "book-fan",
  [OPEN_LIBRARY_SHELF_KEY]: "already-read",
};

/** A sortpile server that answers `body`, and the URLs it was asked. */
function server(body: unknown, status = 200) {
  const urls: string[] = [];
  const fetchFn: typeof fetch = (input) => {
    urls.push(String(input));
    return Promise.resolve(Response.json(body, { status }));
  };
  return { adapter: createOpenLibraryAdapter(fetchFn), urls };
}

describe("shelfRows", () => {
  it("gives a book its work's page, with what the shelf says until its preview comes", () => {
    const rows = shelfRows(BOOKS);
    expect(rows).toEqual([
      {
        targetUrl: "https://openlibrary.org/works/OL893414W",
        fallbackPreview: {
          title: "Dune",
          site: "Open Library",
          authors: ["Frank Herbert"],
          imageUrl: COVER,
          releaseDate: "1965",
        },
        addedToSourceAt: 5,
      },
      { targetUrl: "https://openlibrary.org/works/OL2W" },
    ]);
    // The key names the work, so its catalog entry needs no lookup (§5.5.4).
    expect(normalizeUrl(rows[0]!.targetUrl!)).toBe(
      "openlibrary:work:OL893414W",
    );
  });
});

describe("the Open Library adapter", () => {
  it("resolves the URL of a person's page to the username, and names the Source for the shelf", async () => {
    const { adapter, urls } = server({ items: [] });
    expect(
      await adapter.resolve?.({
        ...CONFIG,
        [OPEN_LIBRARY_USER_KEY]: "https://openlibrary.org/people/book-fan",
      }),
    ).toEqual({ config: CONFIG, name: "Open Library Already Read: book-fan" });
    expect(adapter.defaultName({})).toBe("Open Library reading log");
    await expect(
      adapter.resolve?.({ [OPEN_LIBRARY_USER_KEY]: "a/b" }),
    ).rejects.toThrow(/isn't an Open Library username/);
    await expect(adapter.resolve?.({})).rejects.toThrow(/Enter an/);
    expect(urls).toEqual([]);
  });

  it("fetches a shelf as rows, and an empty one as none", async () => {
    const full = server({ items: BOOKS });
    expect(await full.adapter.fetch(CONFIG)).toHaveLength(2);
    expect(full.urls).toEqual([
      "/api/openlibrary/shelf?user=book-fan&shelf=already-read",
    ]);
    expect(await server({ items: [] }).adapter.fetch(CONFIG)).toEqual([]);
  });

  it("gives a shelf that didn't come whole as a partial fetch", async () => {
    const error: unknown = await server({ items: BOOKS, total: 250 })
      .adapter.fetch(CONFIG)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PartialFetchError);
    expect((error as PartialFetchError).rows).toHaveLength(2);
    expect((error as PartialFetchError).message).toBe(
      "Open Library returned only 2 of 250 books on this shelf. Refresh to try again.",
    );
  });

  it("fails with the server's message, such as a private log's", async () => {
    await expect(
      server({ error: "It is private." }, 404).adapter.fetch(CONFIG),
    ).rejects.toThrow("It is private.");
  });
});
