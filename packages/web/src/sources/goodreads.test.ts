import { readFileSync } from "node:fs";
import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import type { MultiSourceFile } from "./adapter.ts";
import { goodreadsAdapter } from "./goodreads.ts";
import {
  CUT_SHORT,
  NO_BOOKS,
  NOT_A_GOODREADS_EXPORT,
  parseGoodreadsExport,
  shelfRows,
  shelvesOf,
} from "./goodreads/export.ts";

/** K1's made-up export, in the real columns. */
const EXPORT = readFileSync(
  new URL(
    "../../test/fixtures/goodreads/goodreads_library_export.csv",
    import.meta.url,
  ),
  "utf8",
);
const HEADER = EXPORT.slice(0, EXPORT.indexOf("\n") + 1);
const books = parseGoodreadsExport(EXPORT);
const url = (id: string) => `https://www.goodreads.com/book/show/${id}`;

/** An export of rows with only the columns that a test is about. */
function exportOf(...rows: Record<string, string>[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const all = [...new Set([...HEADER.trim().split(","), ...columns])];
  const line = (fields: string[]) =>
    fields.map((field) => `"${field.replaceAll('"', '""')}"`).join(",");
  return [all, ...rows.map((row) => all.map((c) => row[c] ?? ""))]
    .map(line)
    .join("\n");
}

async function read(text: string): Promise<MultiSourceFile> {
  const file = await goodreadsAdapter.file!.read(
    new File([text], "goodreads_library_export.csv"),
  );
  if (file.holds !== "several") throw new Error("An export holds several.");
  return file;
}

describe("shelvesOf", () => {
  it("lists the built-in shelves, then the user's, with their books", () => {
    expect(shelvesOf(books)).toEqual([
      { id: "to-read", name: "Want to Read", count: 2 },
      { id: "currently-reading", name: "Currently Reading", count: 1 },
      { id: "read", name: "Read", count: 2 },
      { id: "favourites", name: "favourites", count: 2 },
      { id: "sand", name: "sand", count: 1 },
    ]);
  });
});

describe("shelfRows", () => {
  it("gives a book its link, query, title, author, Own rating, date and tags", () => {
    const [dune] = shelfRows(books, "sand");
    expect(dune).toEqual({
      targetUrl: url("104"),
      catalogQuery: { isbn: "9780441013593", goodreadsId: "104" },
      rowTitle: { title: "Dune (Dune, #1)", authors: ["Frank Herbert"] },
      fallbackPreview: {
        title: "Dune (Dune, #1)",
        authors: ["Frank Herbert"],
        site: "Goodreads",
      },
      rank: 2,
      addedToSourceAt: Date.UTC(2026, 0, 3),
      ownRating: 100,
      userTags: ["sand", "favourites"],
    });
  });

  it("ranks a shelf by its positions, and the read shelf by the date added, newest first", () => {
    const ranks = (shelf: string) =>
      shelfRows(books, shelf).map((row) => [row.targetUrl, row.rank]);
    expect(ranks("to-read")).toEqual([
      [url("5907"), 2],
      [url("4671"), 1],
    ]);
    expect(ranks("read")).toEqual([
      [url("104"), undefined],
      [url("999999999999"), undefined],
    ]);
  });

  it("asks by the Goodreads id alone without an ISBN, and gives an unrated book no Own rating", () => {
    const gatsby = shelfRows(books, "to-read")[1]!;
    expect(gatsby.catalogQuery).toEqual({ goodreadsId: "4671" });
    expect(gatsby).not.toHaveProperty("ownRating");
    expect(gatsby).not.toHaveProperty("userTags");
  });

  it("falls back to the ISBN-10, and takes a shelf of the user's that is exclusive", () => {
    const [row] = shelfRows(
      parseGoodreadsExport(
        exportOf({
          "Book Id": "7",
          Title: "  A   Title ",
          Author: "Ann  Author",
          ISBN: '="0441013597"',
          ISBN13: '=""',
          "My Rating": "3.0",
          "Exclusive Shelf": "gave-up",
        }),
      ),
      "gave-up",
    );
    expect(row).toMatchObject({
      catalogQuery: { isbn: "9780441013593", goodreadsId: "7" },
      rowTitle: { title: "A Title", authors: ["Ann Author"] },
      ownRating: 60,
      userTags: ["gave-up"],
    });
  });

  it("gives nothing for an empty built-in shelf, and throws for a missing one of the user's", () => {
    const one = parseGoodreadsExport(
      exportOf({ "Book Id": "7", Title: "A", "Exclusive Shelf": "read" }),
    );
    expect(shelfRows(one, "to-read")).toEqual([]);
    expect(() => shelfRows(one, "sand")).toThrow(/no books on the shelf sand/);
  });
});

describe("goodreadsAdapter", () => {
  it.each([
    ["an empty file", "", NOT_A_GOODREADS_EXPORT],
    [
      "another CSV file",
      "Date,Name,Year\n2026-01-01,A,2001\n",
      NOT_A_GOODREADS_EXPORT,
    ],
    ["a binary file", "\u0000\u0001", NOT_A_GOODREADS_EXPORT],
    ["an export with no books", HEADER, NO_BOOKS],
    [
      "an export cut within its last row",
      EXPORT.slice(0, EXPORT.lastIndexOf(",read,")),
      CUT_SHORT,
    ],
    [
      "an export cut within a quoted field",
      EXPORT.slice(0, EXPORT.indexOf("favourites (#1)")),
      CUT_SHORT,
    ],
  ])("refuses %s", async (_name, text, message) => {
    await expect(read(text)).rejects.toThrow(message);
  });

  it("imports the shelves, refreshes them all from a newer export, and stores nothing private", async () => {
    let clock = 0;
    const ctx: Context = { newId: sequentialIds("id"), now: () => ++clock };
    let state: State = emptyState();
    const run = (operation: Operation) => {
      const result = apply(state, operation, ctx);
      state = result.state;
      return result;
    };
    const titles = (shelf: string) => {
      const source = Object.values(state.sources).find(
        (s) => s.config["shelf"] === shelf,
      )!;
      return source.itemIds.map((id) => state.items[id]!.rowTitle!.title);
    };

    const file = await read(EXPORT);
    for (const part of file.newParts(state)) {
      if (part.id === "sand") continue;
      run({
        kind: "addSource",
        source: {
          kind: part.kind,
          name: part.name,
          config: part.config,
          type: "book",
          useSharedMetadata: true,
        },
        rows: part.rows(),
      });
    }
    expect(titles("to-read")).toEqual([
      "The Great Gatsby",
      "The Hobbit, or There and Back Again",
    ]);
    expect(titles("favourites")).toEqual([
      "Dune (Dune, #1)",
      "Pride and Prejudice",
    ]);
    expect(file.newParts(state).map((part) => part.id)).toEqual(["sand"]);
    expect(toBackup(state)).not.toMatch(/made-up|quotes/i);

    // Newer: Gatsby read, nothing being read, and no book on favourites any more.
    const newer = await read(
      exportOf(
        {
          "Book Id": "5907",
          Title: "The Hobbit",
          Bookshelves: "to-read",
          "Bookshelves with positions": "to-read (#1)",
          "Exclusive Shelf": "to-read",
        },
        { "Book Id": "4671", Title: "Gatsby", "Exclusive Shelf": "read" },
      ),
    );
    const before = state;
    const anyId = Object.keys(state.sources)[0]!;
    const plan = newer.refresh(state, anyId);
    expect(newer.confirmRefresh).toBe(true);
    expect(plan.accepted).toBe(true);
    expect(
      plan.errors.map(({ sourceId }) => state.sources[sourceId]!.name),
    ).toEqual(["Goodreads: favourites"]);
    const { inverse } = run({
      kind: "batch",
      operations: plan.refreshes.map((refresh) => ({
        kind: "refreshSource",
        ...refresh,
      })),
    });
    expect(titles("to-read")).toEqual(["The Hobbit"]);
    expect(titles("currently-reading")).toEqual([]);
    expect(titles("read")).toEqual(["Gatsby"]);
    expect(titles("favourites")).toHaveLength(2);
    expect(apply(state, inverse, ctx).state).toEqual(before);
  });
});
