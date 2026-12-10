// The Letterboxd diary's top-up (SPEC §4.3, §6, §12.2): the diary entries of a member's public RSS feed,
// an official feed. The feed's facts are in docs/measurements/F1.md §3. Its answer is user data, so
// nothing here is cached (ADR 0002).
import {
  decodeEntities,
  LETTERBOXD_USERNAME,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  type LetterboxdDiaryEntry,
  type LetterboxdDiaryResponse,
} from "@sortpile/core";
import { DomUtils, parseDocument } from "htmlparser2";
import { USER_AGENT } from "../net/safe-fetch.ts";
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
  const fetchFn = options.fetch ?? fetch;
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
  return { title, year, url, watchedAt, ...(tmdbId > 0 ? { tmdbId } : {}) };
}

/**
 * The feed's diary entries, one per film with its latest watched date, in the feed's order of each
 * film's first entry (newest logged first). Throws when the text isn't an RSS feed.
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
    // Entries come newest logged first, not newest watched (F1 §3): the latest date wins.
    if (known === undefined) films.set(entry.url, entry);
    else if (entry.watchedAt > known.watchedAt)
      films.set(entry.url, { ...entry, ...withTmdb(known, entry) });
  }
  return [...films.values()];
}

/** Keeps a TMDB id one entry of the film had and the other lacks. */
function withTmdb(
  a: LetterboxdDiaryEntry,
  b: LetterboxdDiaryEntry,
): Partial<LetterboxdDiaryEntry> {
  const tmdbId = b.tmdbId ?? a.tmdbId;
  return tmdbId === undefined ? {} : { tmdbId };
}
