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
import {
  newParts,
  type MultiSourceFile,
  type SourceFilePart,
} from "./adapter.ts";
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

  it("gives nothing for a shelf that no book is on", () => {
    const one = parseGoodreadsExport(
      exportOf({ "Book Id": "7", Title: "A", "Exclusive Shelf": "read" }),
    );
    expect(shelfRows(one, "to-read")).toEqual([]);
    expect(shelfRows(one, "sand")).toEqual([]);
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
    [
      "an export cut within its last row and padded with NULs",
      EXPORT.slice(0, EXPORT.lastIndexOf(",read,")) + "\0".repeat(100),
      CUT_SHORT,
    ],
    [
      "an export with NULs between its rows",
      EXPORT.replace("\n", "\n\0\0"),
      NOT_A_GOODREADS_EXPORT,
    ],
  ])("refuses %s", async (_name, text, message) => {
    await expect(read(text)).rejects.toThrow(message);
  });

  it("reads an export padded with NULs as the same one without them", async () => {
    const shelves = (file: MultiSourceFile) =>
      file.parts(emptyState()).map((part) => [part.name, part.rows()]);
    expect(shelves(await read(EXPORT + "\0".repeat(100)))).toEqual(
      shelves(await read(EXPORT)),
    );
  });

  it("imports the shelves, refreshes the chosen ones from a newer export, and stores nothing private", async () => {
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
    const add = (part: SourceFilePart) =>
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
    for (const part of newParts(file, state)) if (part.id !== "sand") add(part);
    expect(titles("to-read")).toEqual([
      "The Great Gatsby",
      "The Hobbit, or There and Back Again",
    ]);
    expect(titles("favourites")).toEqual([
      "Dune (Dune, #1)",
      "Pride and Prejudice",
    ]);
    expect(newParts(file, state).map((part) => part.id)).toEqual(["sand"]);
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
    const plan = newer.refresh(state, Object.keys(state.sources)[0]!);
    if (!("choices" in plan)) throw new Error("The person chooses the Piles.");
    expect(
      plan.choices.map(({ sourceId, rows, missing }) => [
        state.sources[sourceId]!.name,
        rows.length,
        missing,
      ]),
    ).toEqual([
      ["Goodreads: Want to Read", 1, undefined],
      ["Goodreads: Currently Reading", 0, "this export has no books on it"],
      ["Goodreads: Read", 1, undefined],
      [
        "Goodreads: favourites",
        0,
        "not in this export: deleted or renamed at Goodreads?",
      ],
    ]);
    const { inverse } = run({
      kind: "batch",
      operations: plan.choices
        .filter(({ missing }) => missing === undefined)
        .map(({ sourceId, rows }) => ({
          kind: "refreshSource",
          sourceId,
          rows,
        })),
    });
    expect(titles("to-read")).toEqual(["The Hobbit"]);
    expect(titles("currently-reading")).toHaveLength(1);
    expect(titles("read")).toEqual(["Gatsby"]);
    expect(titles("favourites")).toHaveLength(2);
    expect(apply(state, inverse, ctx).state).toEqual(before);

    // A shelf that is a Pile already can be another person's: its next Pile has the first name that is free.
    const readPart = () =>
      file.parts(state).find((part) => part.id === "read")!;
    expect(readPart()).toMatchObject({
      added: true,
      name: "Goodreads: Read (2)",
    });
    add(readPart());
    expect(readPart().name).toBe("Goodreads: Read (3)");

    // One export fits only one of the two: the one it is uploaded to, if any. A shelf of one Pile isn't shared.
    const idOf = (name: string) =>
      Object.values(state.sources).find((source) => source.name === name)!.id;
    const sharedFrom = (from: MultiSourceFile, name: string) => {
      const answer = from.refresh(state, idOf(name));
      if (!("choices" in answer)) throw new Error("The person chooses.");
      return answer.choices
        .filter(({ shared }) => shared !== undefined)
        .map(({ sourceId }) => state.sources[sourceId]!.name);
    };
    const both = ["Goodreads: Read", "Goodreads: Read (2)"];
    expect(sharedFrom(newer, both[0]!)).toEqual([both[1]]);
    expect(sharedFrom(newer, both[1]!)).toEqual([both[0]]);
    expect(sharedFrom(newer, "Goodreads: Want to Read")).toEqual(both);
    // A file without the shelf says only that.
    const without = await read(
      exportOf({ "Book Id": "7", Title: "A", "Exclusive Shelf": "to-read" }),
    );
    expect(sharedFrom(without, both[0]!)).toEqual([]);
  });
});
