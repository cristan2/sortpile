import { describe, expect, it } from "vitest";
import {
  isOwnRating,
  ownRatingFromPoints,
  ownRatingFromStars,
  starsOfOwnRating,
} from "./rating.ts";

describe("Own ratings", () => {
  it("reads Letterboxd's half stars onto the 0 to 100 scale", () => {
    expect(ownRatingFromStars("0.5")).toBe(10);
    expect(ownRatingFromStars("3.5")).toBe(70);
    expect(ownRatingFromStars("4.0")).toBe(80);
    expect(ownRatingFromStars("2")).toBe(40);
    expect(ownRatingFromStars(5)).toBe(100);
  });

  it("reads a blank, a zero or a rating off the half stars as unrated", () => {
    for (const stars of [
      "",
      " ",
      "0",
      "0.0",
      "3.3",
      "5.5",
      "6",
      "four",
      undefined,
    ])
      expect(ownRatingFromStars(stars)).toBeUndefined();
  });

  it("reads IMDb's whole points from 1 to 10, and anything else as unrated", () => {
    expect(ownRatingFromPoints("1")).toBe(10);
    expect(ownRatingFromPoints(" 7 ")).toBe(70);
    expect(ownRatingFromPoints("10")).toBe(100);
    for (const points of ["", " ", "0", "11", "7.5", "-1", "ten", undefined])
      expect(ownRatingFromPoints(points)).toBeUndefined();
  });

  it("shows every rating again as the half stars it came from", () => {
    for (let half = 1; half <= 10; half++) {
      const rating = ownRatingFromStars(half / 2)!;
      expect(isOwnRating(rating)).toBe(true);
      expect(starsOfOwnRating(rating)).toBe(half / 2);
    }
  });

  it("refuses values that aren't a whole number of half stars", () => {
    for (const value of [0, -10, 15, 110, 70.5, "70", null])
      expect(isOwnRating(value)).toBe(false);
  });
});
