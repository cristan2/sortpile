// The Letterboxd diary's top-up (SPEC §4.3, §6, §12.2): the diary entries of a member's public RSS feed,
// an official feed. The feed's facts are in docs/measurements/F1.md §3. Its answer is user data, so
// nothing here is cached (ADR 0002).
import {
  decodeEntities,
  LETTERBOXD_USERNAME,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  ownRatingFromStars,
  type LetterboxdDiaryEntry,
  type LetterboxdDiaryResponse,
} from "@sortpile/core";
import { DomUtils, parseDocument } from "htmlparser2";
import { USER_AGENT } from "../net/safe-fetch.ts";
import { recordingSourceFetch } from "../inspect/source-fetch.ts";
import { SourceError, STATUS } from "./errors.ts";

/** How long the feed may take to answer *(default)*. */
export const LETTERBOXD_TIMEOUT_MS = 10_000;

/** The most of the feed read, in bytes *(default)*. Its 50 entries take about 100 kB (F1). */
export const MAX_FEED_BYTES = 2 * 1024 * 1024;

const LETTERBOXD_HOST = "letterboxd.com";

/** A diary entry's film link: `/<user>/film/<slug>/`, with a `/<n>/` suffix on a later entry (F1 §3). */
const FILM_PATH = /^\/[^/]+\/film\/([^/]+)\/(?:\d+\/)?$/;

/** An element of the parsed feed. */
type FeedElement = ReturnType<typeof DomUtils.getElementsByTagName>[number];

/** A `letterboxd:watchedDate`. */
const WATCHED_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A positive whole number, as `letterboxd:filmYear` and `tmdb:movieId` hold. */
const WHOLE = /^\d{1,10}$/;

/** An RSS `pubDate`'s day, month and year: `Tue, 8 Dec 2026 09:12:40 +1300`. */
const PUB_DATE = /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\b/;

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;

/** The day of an RSS `pubDate` in its own time zone, `YYYY-MM-DD`, or undefined. */
export function pubDay(pubDate: string): string | undefined {
  const match = PUB_DATE.exec(pubDate.trim());
  if (match === null) return undefined;
  const month = MONTHS.indexOf(
    (match[2] ?? "").toLowerCase() as (typeof MONTHS)[number],
  );
  if (month < 0) return undefined;
  return `${match[3]}-${String(month + 1).padStart(2, "0")}-${(match[1] ?? "").padStart(2, "0")}`;
}

export interface LetterboxdSources {
  diary(user: string): Promise<LetterboxdDiaryResponse>;
}

export interface LetterboxdSourcesOptions {
  /** Replaceable in tests, which replay recorded feeds. */
  readonly fetch?: typeof fetch;
}

/** The feed's URL for a username, refusing one that isn't a Letterboxd username before any request. */
export function feedUrl(user: string): string {
  const name = user.trim();
  if (name === "")
    throw new SourceError(
      "This Letterboxd diary has no username. Upload the member's export ZIP again.",
      STATUS.badRequest,
    );
  if (!LETTERBOXD_USERNAME.test(name))
    throw new SourceError(
      `"${name}" isn't a Letterboxd username: they hold only letters, digits and underscores.`,
      STATUS.badRequest,
    );
  return `https://${LETTERBOXD_HOST}/${name}/rss/`;
}

export function createLetterboxdSources(
  options: LetterboxdSourcesOptions = {},
): LetterboxdSources {
  const fetchFn = recordingSourceFetch(options.fetch ?? fetch);
  return {
    async diary(user) {
      const url = feedUrl(user);
      let response: Response;
      try {
        response = await fetchFn(url, {
          headers: { "user-agent": USER_AGENT },
          signal: AbortSignal.timeout(LETTERBOXD_TIMEOUT_MS),
        });
      } catch {
        throw new SourceError(
          "Letterboxd didn't answer. Try again later.",
          STATUS.badGateway,
        );
      }
      if (response.status === STATUS.notFound)
        throw new SourceError(
          `Letterboxd has no member called "${user.trim()}". Check the username in this Source's settings.`,
          STATUS.notFound,
        );
      if (!response.ok)
        throw new SourceError(
          `Letterboxd refused the diary's feed (HTTP ${response.status}). Try again later.`,
          STATUS.badGateway,
        );
      return { items: diaryEntries(await readText(response)) };
    },
  };
}

/** The body as text, at most `MAX_FEED_BYTES` of it. */
async function readText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  let complete = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        break;
      }
      bytes += value.byteLength;
      if (bytes > MAX_FEED_BYTES)
        throw new SourceError(
          "Letterboxd's feed was too large. Try again later.",
          STATUS.badGateway,
        );
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError(
      "Letterboxd's feed broke off. Try again later.",
      STATUS.badGateway,
    );
  } finally {
    // A feed left unread (too large, broken off) is cancelled, so its download stops too.
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return text + decoder.decode();
}

/** The trimmed text of an element's first child named `name`, or undefined. */
function field(item: FeedElement, name: string): string | undefined {
  const element = DomUtils.findOne(
    (child) => child.name === name,
    item.children,
    false,
  );
  return element === null ? undefined : DomUtils.textContent(element).trim();
}

/** Of a feed entry's link, the film's own page: `https://letterboxd.com/film/<slug>/`, or undefined. */
export function filmUrl(link: string): string | undefined {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return undefined;
  }
  const host = url.hostname.replace(/^www\./, "");
  const match = FILM_PATH.exec(url.pathname);
  if (host !== LETTERBOXD_HOST || match === null) return undefined;
  return `https://${LETTERBOXD_HOST}/film/${match[1]}/`;
}

/** One diary entry of the feed, or undefined for a list entry or a broken one. */
function entryOf(item: FeedElement): LetterboxdDiaryEntry | undefined {
  // A diary entry has the film's fields and a film link; `guid`'s prefix alone isn't trusted (F1 §3).
  const rawTitle = field(item, "letterboxd:filmTitle");
  const url = filmUrl(field(item, "link") ?? "");
  const yearText = field(item, "letterboxd:filmYear") ?? "";
  const watchedAt = field(item, "letterboxd:watchedDate") ?? "";
  if (rawTitle === undefined || url === undefined) return undefined;
  const title = decodeEntities(rawTitle);
  const year = WHOLE.test(yearText) ? Number(yearText) : Number.NaN;
  if (
    title === "" ||
    !(year >= MIN_CATALOG_YEAR && year <= MAX_CATALOG_YEAR) ||
    !WATCHED_DATE.test(watchedAt)
  )
    return undefined;
  const tmdbText = field(item, "tmdb:movieId") ?? "";
  const tmdbId = WHOLE.test(tmdbText) ? Number(tmdbText) : 0;
  const stars = field(item, "letterboxd:memberRating") ?? "";
  const ratedOn = pubDay(field(item, "pubDate") ?? "");
  return {
    title,
    year,
    url,
    watchedAt,
    ...(tmdbId > 0 ? { tmdbId } : {}),
    ...(ownRatingFromStars(stars) !== undefined
      ? { memberRating: stars, ...(ratedOn === undefined ? {} : { ratedOn }) }
      : {}),
    memberLike: field(item, "letterboxd:memberLike") === "Yes",
  };
}

/**
 * The feed's diary entries, one per film with its latest watched date, in the feed's order of each
 * film's first entry (newest logged first). A film's like is its newest logged entry's, and its rating
 * that of its newest logged entry that has one (a rewatch logged without stars doesn't unrate it).
 * Throws when the text isn't an RSS feed.
 */
export function diaryEntries(xml: string): LetterboxdDiaryEntry[] {
  const document = parseDocument(xml, { xmlMode: true });
  const channel = DomUtils.findOne(
    (element) => element.name === "channel",
    document.children,
    true,
  );
  if (
    channel === null ||
    channel.parent === null ||
    !("name" in channel.parent) ||
    channel.parent.name !== "rss"
  )
    throw new SourceError(
      "Letterboxd's answer wasn't the diary's feed. Try again later.",
      STATUS.badGateway,
    );
  const films = new Map<string, LetterboxdDiaryEntry>();
  for (const item of DomUtils.getElementsByTagName(
    "item",
    channel.children,
    false,
  )) {
    const entry = entryOf(item);
    if (entry === undefined) continue;
    const known = films.get(entry.url);
    films.set(entry.url, known === undefined ? entry : merged(known, entry));
  }
  return [...films.values()];
}

/**
 * One film's entry of two of its feed entries, `newer` logged after `older` (the feed lists entries
 * newest logged first, not newest watched, F1 §3): the latest watched date, a TMDB id either has, the
 * newer entry's like, and the newer entry's rating, or the older one's when the newer has none.
 */
function merged(
  newer: LetterboxdDiaryEntry,
  older: LetterboxdDiaryEntry,
): LetterboxdDiaryEntry {
  const watched = older.watchedAt > newer.watchedAt ? older : newer;
  const tmdbId = watched.tmdbId ?? newer.tmdbId ?? older.tmdbId;
  const rated = newer.memberRating === undefined ? older : newer;
  return {
    title: watched.title,
    year: watched.year,
    url: watched.url,
    watchedAt: watched.watchedAt,
    ...(tmdbId === undefined ? {} : { tmdbId }),
    ...(rated.memberRating === undefined
      ? {}
      : {
          memberRating: rated.memberRating,
          ...(rated.ratedOn === undefined ? {} : { ratedOn: rated.ratedOn }),
        }),
    memberLike: newer.memberLike,
  };
}
