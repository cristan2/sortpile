import { describe, expect, it } from "vitest";
import { sourceKindsOfLink } from "./inspect.ts";
import { openLibraryShelfUrl, openLibraryUserOf } from "./open-library.ts";

describe("openLibraryUserOf", () => {
  it.each([
    ["Book_Fan-1", "Book_Fan-1"],
    [" book-fan ", "book-fan"],
    ["https://openlibrary.org/people/Book-Fan", "Book-Fan"],
    ["openlibrary.org/people/book-fan/books/already-read?page=2", "book-fan"],
    ["https://www.openlibrary.org/people/book-fan#top", "book-fan"],
  ])("reads %j", (text, user) => {
    expect(openLibraryUserOf(text)).toBe(user);
  });

  it.each([
    "",
    "a b",
    "..",
    "https://openlibrary.org/people/..",
    "https://openlibrary.org/works/OL893414W",
    "https://example.com/book-fan",
  ])("refuses %j", (text) => {
    expect(openLibraryUserOf(text)).toBeUndefined();
  });
});

describe("the Source kinds of an Open Library link", () => {
  it.each([
    "https://openlibrary.org/people/Book-Fan",
    "openlibrary.org/people/book-fan/books",
    openLibraryShelfUrl("book-fan", "already-read"),
  ])("%s has a shelf", (link) => {
    expect(sourceKindsOfLink(link)).toEqual(["openlibrary-shelf"]);
  });

  it.each([
    "https://openlibrary.org/people",
    "https://openlibrary.org/people/book-fan/lists",
    "https://openlibrary.org/people/book-fan/books/loans",
    "https://openlibrary.org/works/OL893414W",
  ])("%s has none", (link) => {
    expect(sourceKindsOfLink(link)).toEqual([]);
  });
});
