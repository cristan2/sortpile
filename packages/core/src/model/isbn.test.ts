import { describe, expect, it } from "vitest";
import { isbn13Of } from "./isbn.ts";

describe("isbn13Of", () => {
  it.each([
    ["9780441013593", "9780441013593"],
    ["978-0-441-01359-3", "9780441013593"],
    ["0441013597", "9780441013593"],
    [" 0-441-01359-7 ", "9780441013593"],
    ["080442957X", "9780804429573"],
    ["080442957x", "9780804429573"],
    ["9791032305690", "9791032305690"],
  ])("reads %s as %s", (text, isbn) => {
    expect(isbn13Of(text)).toBe(isbn);
  });

  it.each([
    "9780441013594", // a wrong check digit
    "0441013598",
    "9999999999999", // Open Library holds this one (K1)
    "X441013597",
    "978044101359",
    "",
    "Dune",
  ])("refuses %j", (text) => {
    expect(isbn13Of(text)).toBeUndefined();
  });
});
