// A Letterboxd export ZIP once unzipped (§6 `letterboxd-zip`, `letterboxd-diary`; docs/measurements/F1.md
// §2): which of its files can become Sources, and the Source rows of each. Pure functions: the files come
// in as text, and nothing is fetched from Letterboxd (ADR 0004).
import {
  isUrl,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  ownRatingFromStars,
  SITE_NAMES,
  mergeTags,
  splitTags,
  type Source,
  type SourceKind,
  type SourceRow,
  type Timestamp,
  type TitleYearQuery,
} from "@sortpile/core";
import { isBlank, parseCsv, parseTable, withHeader } from "./csv.ts";

/** The files of an export, by their path in the ZIP, as text. */
export type ExportFiles = ReadonlyMap<string, string>;

/** An export ZIP: its member's username (from `profile.csv`) and its files. */
export interface LetterboxdExport {
  readonly username: string;
  readonly files: ExportFiles;
}

export const PROFILE_FILE = "profile.csv";
export const WATCHLIST_FILE = "watchlist.csv";
export const WATCHED_FILE = "watched.csv";
export const DIARY_FILE = "diary.csv";
/** The member's star rating of each film they rated, with the day they rated it. */
export const RATINGS_FILE = "ratings.csv";
/** The films the member likes. */
export const LIKED_FILMS_FILE = "likes/films.csv";
const LIST_FOLDER = "lists/";

/** The site a Letterboxd row's preview names. */
export const LETTERBOXD_SITE = SITE_NAMES.letterboxd;

/**
 * The config keys of a Letterboxd Source. It holds the file's path in the ZIP and the username, never
 * the file's contents (user data stays in the browser, but a Source's config isn't a copy of its rows).
 */
export const LETTERBOXD_CONFIG = {
  /** The file the rows come from: `watchlist.csv`, `watched.csv` or `lists/<slug>.csv`. */
  file: "file",
  /** The diary's watched dates: `diary.csv`. */
  diaryFile: "diaryFile",
  username: "username",
  /** A list's display name, for the message when a newer export lacks it. */
  list: "list",
} as const;

export const NOT_AN_EXPORT =
  "This file isn't a Letterboxd export ZIP. On letterboxd.com, choose Settings, Data, Export your data, and upload the ZIP it gives.";

/** Reads the username of an export's files, or throws when they aren't an export. */
export function readExport(files: ExportFiles): LetterboxdExport {
  const profile = files.get(PROFILE_FILE);
  const username =
    profile === undefined ? "" : (parseTable(profile)[0]?.["Username"] ?? "");
  if (username.trim() === "") throw new Error(NOT_AN_EXPORT);
  return { username: username.trim(), files };
}

/** A file of an export that can become a Source, as the Add Source dialog offers it. */
export interface LetterboxdChoice {
  /** What the dialog's tick box says: "Watchlist", "Diary", or the list's name. */
  readonly label: string;
  readonly kind: SourceKind;
  readonly name: string;
  readonly config: Source["config"];
}

/** A Letterboxd Source's name (§6). */
export function letterboxdSourceName(
  kind: SourceKind,
  config: Source["config"],
): string {
  const username = config[LETTERBOXD_CONFIG.username] ?? "";
  if (kind === "letterboxd-diary") return `Letterboxd diary: ${username}`;
  const list = config[LETTERBOXD_CONFIG.list];
  return list === undefined
    ? `Letterboxd watchlist: ${username}`
    : `Letterboxd list: ${list}`;
}

function choice(
  label: string,
  kind: SourceKind,
  config: Source["config"],
): LetterboxdChoice {
  return { label, kind, config, name: letterboxdSourceName(kind, config) };
}

/** The files of an export that can become Sources: the watchlist, the diary, then each list by name. */
export function exportChoices(exp: LetterboxdExport): LetterboxdChoice[] {
  const { username } = exp;
  const choices: LetterboxdChoice[] = [];
  if (exp.files.has(WATCHLIST_FILE))
    choices.push(
      choice("Watchlist", "letterboxd-zip", {
        file: WATCHLIST_FILE,
        username,
      }),
    );
  if (exp.files.has(WATCHED_FILE) && exp.files.has(DIARY_FILE))
    choices.push(
      choice("Diary", "letterboxd-diary", {
        file: WATCHED_FILE,
        diaryFile: DIARY_FILE,
        username,
      }),
    );
  const lists = [...exp.files.keys()]
    .filter((path) => path.startsWith(LIST_FOLDER) && path.endsWith(".csv"))
    .sort();
  for (const path of lists) {
    const list = parseList(exp.files.get(path)!).name;
    choices.push(
      choice(list, "letterboxd-zip", { file: path, username, list }),
    );
  }
  return choices;
}

/** A list file: its display name from the header block, and its rows. */
export function parseList(text: string): {
  name: string;
  rows: Record<string, string>[];
} {
  // A version line, the list's own header and row, a blank line, then the rows' header and the rows.
  // Descriptions can span lines, so the blank line is found among parsed records, not text lines.
  const records = parseCsv(text);
  const blank = records.findIndex(isBlank);
  const [listHeader = [], listRow = []] = records.slice(1, Math.max(blank, 1));
  const name = listRow[listHeader.indexOf("Name")]?.trim() || "Untitled list";
  if (blank < 0) return { name, rows: [] };
  const [header, ...rows] = records.slice(blank + 1);
  return { name, rows: header === undefined ? [] : withHeader(header, rows) };
}

/**
 * A `YYYY-MM-DD` date as the timestamp of its midnight UTC, or undefined, also for a day the month
 * doesn't have (`2026-02-31`), which `Date.UTC` would roll over into the next month.
 */
export function parseDate(value: string | undefined): Timestamp | undefined {
  const text = value?.trim() ?? "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return undefined;
  const time = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString().slice(0, 10) === text ? time : undefined;
}

/**
 * The diary's rank of a film last watched at `watched` (§6): newest first, so the later the date the
 * lower the rank. The export's rows and the feed's rows rank by the same dates, so a film the feed adds
 * takes its place among the export's (§4.3's top-up never reranks the others).
 */
export function diaryRank(watched: Timestamp): number {
  return -watched;
}

/** A row's `Year` as a number the catalog match takes, or undefined. */
function parseYear(value: string | undefined): number | undefined {
  if (!/^\d{1,4}$/.test(value?.trim() ?? "")) return undefined;
  const year = Number(value);
  return year >= MIN_CATALOG_YEAR && year <= MAX_CATALOG_YEAR
    ? year
    : undefined;
}

/** "Name (Year)", or the name alone without a year. */
export function filmTitle(name: string, year: string): string {
  return year.trim() === "" ? name : `${name} (${year.trim()})`;
}

/**
 * The member's own ratings and likes in an export, by the film's `boxd.it` link: `ratings.csv` and
 * `likes/films.csv` (§6). These links are the films', as in `watched.csv`, the watchlist and the lists,
 * so every Letterboxd Source looks its rows up here. (`diary.csv`'s links are diary entries', so its
 * `Rating` column isn't read.)
 */
export interface OwnFilmData {
  readonly ratings: ReadonlyMap<
    string,
    { readonly ownRating: number; readonly ownRatedAt?: Timestamp }
  >;
  readonly liked: ReadonlySet<string>;
  /**
   * The User tags the member gave each film in `diary.csv` (its `Tags`, `cinema, imax`), the union of its
   * entries', by `filmKey`: the diary's URIs are entries', so a film is matched by its name and year.
   */
  readonly tags: ReadonlyMap<string, readonly string[]>;
  /**
   * The latest day the export's dated files name: it was made no earlier. A film it doesn't rate was
   * unrated as of that day, so a refresh keeps a rating the feed dated later (§4.3).
   */
  readonly asOf?: Timestamp;
}

/** No ratings and no likes: an export lacking both files. */
export const NO_OWN_DATA: OwnFilmData = {
  ratings: new Map(),
  liked: new Set(),
  tags: new Map(),
};

/** The files whose `Date` column says when the member did something: the export is no older. */
const DATED_FILES = [
  RATINGS_FILE,
  LIKED_FILMS_FILE,
  WATCHED_FILE,
  DIARY_FILE,
  WATCHLIST_FILE,
] as const;

/** The latest `Date` of the export's dated files, or undefined when none has one. */
function exportAsOf(files: ExportFiles): Timestamp | undefined {
  let latest: Timestamp | undefined;
  for (const file of DATED_FILES)
    for (const record of parseTable(files.get(file) ?? "")) {
      const date = parseDate(record["Date"]);
      if (date !== undefined && (latest === undefined || date > latest))
        latest = date;
    }
  return latest;
}

/** The own ratings and likes of an export; an export without the files has none. */
export function ownFilmData(files: ExportFiles): OwnFilmData {
  const ratings = new Map<
    string,
    { ownRating: number; ownRatedAt?: Timestamp }
  >();
  for (const record of parseTable(files.get(RATINGS_FILE) ?? "")) {
    const uri = record["Letterboxd URI"]?.trim() ?? "";
    const ownRating = ownRatingFromStars(record["Rating"]);
    if (uri === "" || ownRating === undefined) continue;
    const ownRatedAt = parseDate(record["Date"]);
    ratings.set(uri, {
      ownRating,
      ...(ownRatedAt === undefined ? {} : { ownRatedAt }),
    });
  }
  const liked = new Set<string>();
  for (const record of parseTable(files.get(LIKED_FILMS_FILE) ?? "")) {
    const uri = record["Letterboxd URI"]?.trim() ?? "";
    if (uri !== "") liked.add(uri);
  }
  const asOf = exportAsOf(files);
  return {
    ratings,
    liked,
    tags: diaryTags(files.get(DIARY_FILE) ?? ""),
    ...(asOf === undefined ? {} : { asOf }),
  };
}

/** Each film's diary Tags, the union of its entries', by `filmKey`; films without any are left out. */
export function diaryTags(diary: string): Map<string, string[]> {
  const tags = new Map<string, string[]>();
  for (const entry of parseTable(diary)) {
    const entryTags = splitTags(entry["Tags"]);
    if (entryTags.length === 0) continue;
    const key = filmKey(entry);
    tags.set(key, mergeTags(tags.get(key), entryTags));
  }
  return tags;
}

/**
 * A film row as a Source row, or undefined when it has no `http(s)` URL (an `orphaned/` file can have
 * none). Its preview is "Name (Year)" from Letterboxd, its `catalogQuery` the name and year, and its
 * Own rating, like and User tags the member's in `own`. An unrated film's row is dated by the export's `asOf`.
 */
function filmRow(
  record: Record<string, string>,
  url: string | undefined,
  extra: {
    rank?: number | undefined;
    addedToSourceAt?: Timestamp | undefined;
  },
  own: OwnFilmData,
): SourceRow | undefined {
  const targetUrl = url?.trim() ?? "";
  if (!isUrl(targetUrl)) return undefined;
  const rating =
    own.ratings.get(targetUrl) ??
    (own.asOf === undefined ? undefined : { ownRatedAt: own.asOf });
  const name = record["Name"] ?? "";
  const yearText = record["Year"] ?? "";
  const userTags = own.tags.get(filmKey(record));
  const year = parseYear(yearText);
  const catalogQuery: TitleYearQuery | undefined =
    name.trim() === "" || year === undefined
      ? undefined
      : { title: name, year };
  return {
    targetUrl,
    preview: {
      title: filmTitle(name, yearText) || targetUrl,
      site: LETTERBOXD_SITE,
    },
    ...(catalogQuery === undefined ? {} : { catalogQuery }),
    ...(extra.rank === undefined ? {} : { rank: extra.rank }),
    ...(extra.addedToSourceAt === undefined
      ? {}
      : { addedToSourceAt: extra.addedToSourceAt }),
    ...rating,
    ...(own.liked.has(targetUrl) ? { liked: true } : {}),
    ...(userTags === undefined ? {} : { userTags }),
  };
}

function present<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** The watchlist's rows, in its own order: oldest added first (§6). */
export function watchlistRows(
  text: string,
  own: OwnFilmData = NO_OWN_DATA,
): SourceRow[] {
  return parseTable(text)
    .map((record) =>
      filmRow(
        record,
        record["Letterboxd URI"],
        { addedToSourceAt: parseDate(record["Date"]) },
        own,
      ),
    )
    .filter(present);
}

/** A list's rows, ranked by `Position`. */
export function listRows(
  text: string,
  own: OwnFilmData = NO_OWN_DATA,
): SourceRow[] {
  return parseList(text)
    .rows.map((record) => {
      const position = Number(record["Position"]);
      return filmRow(
        record,
        record["URL"],
        {
          ...(record["Position"]?.trim() !== "" && Number.isFinite(position)
            ? { rank: position }
            : {}),
          addedToSourceAt: parseDate(record["Date"]),
        },
        own,
      );
    })
    .filter(present);
}

/** The identity of a film within one export: its name and year (F1: `watched.csv` has one row per pair). */
function filmKey(record: Record<string, string>): string {
  return `${record["Name"] ?? ""}\u0000${(record["Year"] ?? "").trim()}`;
}

/**
 * The diary's rows: one per film of `watched.csv`, as `diary.csv`'s URIs name diary entries, not films.
 * Ranked by the film's latest `Watched Date` in `diary.csv` (`diaryRank`), newest first, a tie keeping
 * `watched.csv`'s order; films with no diary entry are left unranked, so they come last in
 * `watched.csv`'s order (§6).
 */
export function diaryRows(
  watched: string,
  diary: string,
  own: OwnFilmData = NO_OWN_DATA,
): SourceRow[] {
  const latest = new Map<string, Timestamp>();
  for (const entry of parseTable(diary)) {
    const date = parseDate(entry["Watched Date"]);
    if (date === undefined) continue;
    const key = filmKey(entry);
    const known = latest.get(key);
    if (known === undefined || date > known) latest.set(key, date);
  }
  return parseTable(watched)
    .map((record) => {
      const date = latest.get(filmKey(record));
      return filmRow(
        record,
        record["Letterboxd URI"],
        {
          rank: date === undefined ? undefined : diaryRank(date),
          addedToSourceAt: parseDate(record["Date"]),
        },
        own,
      );
    })
    .filter(present);
}

/** What a newer export says when it lacks a Source's file. */
function missingMessage(kind: SourceKind, config: Source["config"]): string {
  if (kind === "letterboxd-diary") return "This export has no diary.";
  const list = config[LETTERBOXD_CONFIG.list];
  return list === undefined
    ? "This export has no watchlist."
    : `This export has no list ${list}.`;
}

/**
 * The rows of a Letterboxd Source from an export, with the member's own ratings and likes. Throws, with
 * the message its Pile header shows, when the export lacks its file.
 */
export function letterboxdRows(
  kind: SourceKind,
  config: Source["config"],
  exp: LetterboxdExport,
): SourceRow[] {
  const path = config[LETTERBOXD_CONFIG.file] ?? "";
  const text = exp.files.get(path);
  if (text === undefined) throw new Error(missingMessage(kind, config));
  const own = ownFilmData(exp.files);
  if (kind === "letterboxd-diary") {
    // Every export has `diary.csv`, if only its header: without it the ranks would quietly be lost.
    const diary = exp.files.get(
      config[LETTERBOXD_CONFIG.diaryFile] ?? DIARY_FILE,
    );
    if (diary === undefined) throw new Error(missingMessage(kind, config));
    return diaryRows(text, diary, own);
  }
  return path.startsWith(LIST_FOLDER)
    ? listRows(text, own)
    : watchlistRows(text, own);
}
