// An Own rating (§2 `origins`): the user's own rating of an Item at a Source, on the preview rating's
// scale of 0 to 100 so the two sort and compare together. Letterboxd rates in half stars from ½ to 5,
// each half star 10 points, so a rating turns back into half stars without rounding.

/** The top of the rating scale, the preview's and the Own rating's alike. */
export const RATING_SCALE = 100;

/** The stars a Letterboxd rating gives at most. */
export const MAX_STARS = 5;

/** What one half star is worth on the rating scale. */
export const OWN_RATING_PER_HALF_STAR = RATING_SCALE / (MAX_STARS * 2);

/** Whether a value is an Own rating: a whole number of half stars from one to ten. */
export function isOwnRating(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isInteger(value)) return false;
  return (
    value > 0 && value <= RATING_SCALE && value % OWN_RATING_PER_HALF_STAR === 0
  );
}

/**
 * A star rating as written by Letterboxd ("3.5", "4.0", "2") as an Own rating, or undefined when it is
 * blank or not a half star from ½ to 5.
 */
export function ownRatingFromStars(
  stars: string | number | undefined,
): number | undefined {
  const text = String(stars ?? "").trim();
  if (!/^\d(?:\.\d)?$/.test(text)) return undefined;
  const rating = Number(text) * 2 * OWN_RATING_PER_HALF_STAR;
  return isOwnRating(rating) ? rating : undefined;
}

/** The points an IMDb rating gives at most. */
const MAX_IMDB_POINTS = 10;

/**
 * A rating as IMDb's exports write it, a whole number from 1 to 10, as an Own rating, or undefined when it is blank
 * or anything else.
 */
export function ownRatingFromPoints(
  points: string | undefined,
): number | undefined {
  const text = points?.trim() ?? "";
  if (!/^\d{1,2}$/.test(text)) return undefined;
  const rating = Number(text) * (RATING_SCALE / MAX_IMDB_POINTS);
  return isOwnRating(rating) ? rating : undefined;
}

/** An Own rating as stars, ½ to 5, for showing it as Letterboxd does. */
export function starsOfOwnRating(rating: number): number {
  return rating / (2 * OWN_RATING_PER_HALF_STAR);
}
