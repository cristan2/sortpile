import { describe, expect, it } from "vitest";
import {
  comparableTitle,
  isCatalogMatchError,
  isImdbQuery,
  tmdbMovieUrl,
} from "./catalog.ts";

describe("comparableTitle", () => {
  it.each([
    [
      "Mission: Impossible – Dead Reckoning",
      "mission: impossible - dead reckoning",
    ],
    ["A—B‐C−D", "a-b-c-d"],
    ["Ocean’s Eleven", "ocean's eleven"],
    ["“Quoted”", '"quoted"'],
    ["And Then…", "and then..."],
    ["THE MATRIX", "the matrix"],
  ])("maps %j to %j", (title, compared) => {
    expect(comparableTitle(title)).toBe(compared);
  });

  it("keeps diacritics", () => {
    expect(comparableTitle("Léon")).toBe("léon");
    expect(comparableTitle("Léon")).not.toBe(comparableTitle("Leon"));
  });

  it("compares a decomposed title as its composed form", () => {
    expect(comparableTitle("Léon")).toBe(comparableTitle("Léon"));
  });
});

describe("the catalog match shapes", () => {
  it("tells errors, IMDb queries and TMDB URLs apart", () => {
    expect(isCatalogMatchError(null)).toBe(false);
    expect(isCatalogMatchError({ catalog: "tmdb", id: "1", url: "u" })).toBe(
      false,
    );
    expect(isCatalogMatchError({ error: "x" })).toBe(true);
    expect(isImdbQuery({ imdbId: "tt1" })).toBe(true);
    expect(isImdbQuery({ title: "Arrival", year: 2016 })).toBe(false);
    expect(tmdbMovieUrl(603)).toBe("https://www.themoviedb.org/movie/603");
  });
});
