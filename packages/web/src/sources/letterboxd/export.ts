// A Letterboxd export ZIP once unzipped (§6 `letterboxd-zip`, `letterboxd-diary`; docs/measurements/F1.md
// §2): which of its files can become Sources, and the Source rows of each. Pure functions: the files come
// in as text, and nothing is fetched from Letterboxd (ADR 0004).
import {
  isUrl,
  MAX_CATALOG_YEAR,
  MIN_CATALOG_YEAR,
  SITE_NAMES,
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

/** A `YYYY-MM-DD` date as the timestamp of its midnight UTC, or undefined. */
export function parseDate(value: string | undefined): Timestamp | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? "");
  if (match === null) return undefined;
  const time = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(time) ? undefined : time;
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
 * A film row as a Source row, or undefined when it has no `http(s)` URL (an `orphaned/` file can have
 * none). Its preview is "Name (Year)" from Letterboxd, and its `catalogQuery` the name and year.
 */
function filmRow(
  record: Record<string, string>,
  url: string | undefined,
  extra: {
    rank?: number | undefined;
    addedToSourceAt?: Timestamp | undefined;
  },
): SourceRow | undefined {
  const targetUrl = url?.trim() ?? "";
  if (!isUrl(targetUrl)) return undefined;
  const name = record["Name"] ?? "";
  const yearText = record["Year"] ?? "";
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
  };
}

function present<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** The watchlist's rows, in its own order: oldest added first (§6). */
export function watchlistRows(text: string): SourceRow[] {
  return parseTable(text)
    .map((record) =>
      filmRow(record, record["Letterboxd URI"], {
        addedToSourceAt: parseDate(record["Date"]),
      }),
    )
    .filter(present);
}

/** A list's rows, ranked by `Position`. */
export function listRows(text: string): SourceRow[] {
  return parseList(text)
    .rows.map((record) => {
      const position = Number(record["Position"]);
      return filmRow(record, record["URL"], {
        ...(record["Position"]?.trim() !== "" && Number.isFinite(position)
          ? { rank: position }
          : {}),
        addedToSourceAt: parseDate(record["Date"]),
      });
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
export function diaryRows(watched: string, diary: string): SourceRow[] {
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
      return filmRow(record, record["Letterboxd URI"], {
        rank: date === undefined ? undefined : diaryRank(date),
        addedToSourceAt: parseDate(record["Date"]),
      });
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
 * The rows of a Letterboxd Source from an export. Throws, with the message its Pile header shows, when
 * the export lacks its file.
 */
export function letterboxdRows(
  kind: SourceKind,
  config: Source["config"],
  exp: LetterboxdExport,
): SourceRow[] {
  const path = config[LETTERBOXD_CONFIG.file] ?? "";
  const text = exp.files.get(path);
  if (text === undefined) throw new Error(missingMessage(kind, config));
  if (kind === "letterboxd-diary") {
    // Every export has `diary.csv`, if only its header: without it the ranks would quietly be lost.
    const diary = exp.files.get(
      config[LETTERBOXD_CONFIG.diaryFile] ?? DIARY_FILE,
    );
    if (diary === undefined) throw new Error(missingMessage(kind, config));
    return diaryRows(text, diary);
  }
  return path.startsWith(LIST_FOLDER) ? listRows(text) : watchlistRows(text);
}
