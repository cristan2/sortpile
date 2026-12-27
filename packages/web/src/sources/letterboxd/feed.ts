// The Letterboxd diary's top-up (§4.3, §6): the films of the member's RSS feed, which the server reads,
// as Source rows that pair with the export's by title and year.
import {
  ownRatingFromStars,
  tmdbMovieUrl,
  type LetterboxdDiaryEntry,
  type SourceRow,
} from "@sortpile/core";
import { parseDate } from "../date.ts";
import { diaryRank, filmTitle, LETTERBOXD_SITE } from "./export.ts";

/**
 * A feed film as a Source row: its `letterboxd.com/film/` page, the "Name (Year)" preview and the
 * `catalogQuery` a ZIP row has, its exact TMDB catalog entry from `tmdb:movieId` (§5.5.4), and the rank
 * of its latest watched date, the same rank an export row of that date gets. It brings the member's
 * Own rating, dated by the day its entry was logged, and like.
 */
export function feedRow(entry: LetterboxdDiaryEntry): SourceRow {
  const watched = parseDate(entry.watchedAt);
  const ownRating = ownRatingFromStars(entry.memberRating);
  const ownRatedAt = parseDate(entry.ratedOn);
  return {
    targetUrl: entry.url,
    preview: {
      title: filmTitle(entry.title, String(entry.year)),
      site: LETTERBOXD_SITE,
    },
    catalogQuery: { title: entry.title, year: entry.year },
    ...(entry.tmdbId === undefined
      ? {}
      : {
          catalogEntry: {
            catalog: "tmdb",
            id: String(entry.tmdbId),
            url: tmdbMovieUrl(entry.tmdbId),
          },
        }),
    ...(watched === undefined
      ? {}
      : { rank: diaryRank(watched), addedToSourceAt: watched }),
    ...(ownRating === undefined
      ? {}
      : {
          ownRating,
          ...(ownRatedAt === undefined ? {} : { ownRatedAt }),
        }),
    ...(entry.memberLike ? { liked: true } : {}),
  };
}

export function feedRows(
  entries: readonly LetterboxdDiaryEntry[],
): SourceRow[] {
  return entries.map(feedRow);
}
