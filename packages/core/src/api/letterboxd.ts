// The shape of `GET /api/letterboxd/diary` (SPEC §12.2), shared by the web app and the server: the
// diary entries of a member's public RSS feed, which tops up the `letterboxd-diary` Source (§4.3, §6).

export const LETTERBOXD_DIARY_PATH = "/api/letterboxd/diary";

/**
 * A Letterboxd username: letters, digits and underscores. Checked before any request, as a malformed
 * path gets a Cloudflare challenge instead of the feed (docs/measurements/F1.md §3).
 */
export const LETTERBOXD_USERNAME = /^[A-Za-z0-9_]{1,64}$/;

/** One film of the feed: its latest diary entry. */
export interface LetterboxdDiaryEntry {
  /** The film's title, HTML entities decoded. */
  readonly title: string;
  readonly year: number;
  /** The film's page, `https://letterboxd.com/film/<slug>/`, without the member part or a rewatch suffix. */
  readonly url: string;
  /** The latest `letterboxd:watchedDate` of the film's entries in the feed: `YYYY-MM-DD`. */
  readonly watchedAt: string;
  /** The feed's `tmdb:movieId`, when it has one: an exact catalog entry (§5.5.4). */
  readonly tmdbId?: number;
}

/** The feed's films, newest logged first, as the feed lists them. */
export interface LetterboxdDiaryResponse {
  readonly items: readonly LetterboxdDiaryEntry[];
}
