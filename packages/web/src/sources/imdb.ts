// The IMDb Source (§6 `imdb-csv`): the CSV export of a watchlist, a list or the ratings, read in the browser.
// Nothing is fetched from IMDb (ADR 0004), so only a newer export refreshes it (§4.4).
import {
  IMDB_ID,
  ownRatingFromPoints,
  SITE_NAMES,
  type Source,
  type SourceRow,
} from "@sortpile/core";
import type { SingleSourceFile, SourceAdapter } from "./adapter.ts";
import { hasOpenQuote, isCutShort, parseCsv, withHeader } from "./csv.ts";
import { parseDate } from "./date.ts";
import { decodeText } from "./decodeText.ts";
import { distinctName } from "./distinctName.ts";
import { filmTitle } from "./letterboxd/export.ts";

/** The config key of which kind of export a Source holds: an `ImdbExportKind`. */
export const IMDB_EXPORT_KEY = "export";

type ImdbExportKind = "list" | "ratings";

/** What each kind of export is called: as a Source's suggested name, in its settings, and once detected. */
const EXPORT_KINDS: Readonly<
  Record<ImdbExportKind, { name: string; value: string; detected: string }>
> = {
  list: {
    name: "IMDb list",
    value: "a list or the watchlist",
    detected:
      "This is an IMDb list or watchlist. The file doesn't say which, so name it below.",
  },
  ratings: {
    name: "IMDb ratings",
    value: "your ratings",
    detected: "These are your IMDb ratings.",
  },
};

/** Where IMDb gives the exports. */
export const HOW_TO_EXPORT =
  "On imdb.com, on a computer, open your watchlist, one of your lists or your ratings and choose Export. Download the CSV file from your Exports page once it is ready.";
export const NOT_AN_IMDB_EXPORT = `This file isn't an IMDb export of a list or of ratings. ${HOW_TO_EXPORT} Then upload it as it is.`;
export const NO_TITLES = `This IMDb export has no titles. ${HOW_TO_EXPORT} Then upload it as it is.`;
export const CUT_SHORT = `This IMDb export is incomplete: its last row is cut short. ${HOW_TO_EXPORT} Then upload the whole file.`;
export const RATINGS_FOR_A_LIST =
  "This file is an export of your IMDb ratings, but this Pile holds a list or a watchlist. Upload a newer export of that list, or add the ratings as a Source of their own.";
export const LIST_FOR_RATINGS =
  "This file is an export of an IMDb list or watchlist, but this Pile holds your ratings. Upload a newer export of your ratings, or add the list as a Source of its own.";

/**
 * Which kind of export a header is of, by its columns' names, or undefined for another file's. The file's name
 * says nothing: IMDb gives it random characters.
 */
function exportKindOf(header: readonly string[]): ImdbExportKind | undefined {
  if (!header.includes("Const") || !header.includes("Title")) return undefined;
  if (header.includes("Position")) return "list";
  return header.includes("Date Rated") ? "ratings" : undefined;
}

/** A list's `Position` as the Item's rank, or undefined when it isn't a whole number. */
function parsePosition(field: string | undefined): number | undefined {
  const text = field?.trim() ?? "";
  return /^\d+$/.test(text) ? Number(text) : undefined;
}

/**
 * A title's row, or undefined for one that isn't a title's, such as a person's (`nm…`). Only what sortpile uses is
 * read: `Description` holds the user's notes, and `IMDb Rating` is the site's average, not the user's.
 */
function titleRow(
  record: Record<string, string>,
  kind: ImdbExportKind,
): SourceRow | undefined {
  const id = record["Const"]?.trim().toLowerCase() ?? "";
  if (!IMDB_ID.test(id)) return undefined;
  const title = record["Title"]?.trim() ?? "";
  const rank = kind === "list" ? parsePosition(record["Position"]) : undefined;
  const addedToSourceAt = parseDate(
    record[kind === "list" ? "Created" : "Date Rated"],
  );
  const ownRating = ownRatingFromPoints(record["Your Rating"]);
  const ownRatedAt = parseDate(record["Date Rated"]);
  return {
    // From the id, as the two kinds of export spell `URL` differently.
    targetUrl: `https://www.imdb.com/title/${id}/`,
    // The row's own preview, not a fallback one: no page is fetched to replace it, so a newer export must, as when
    // an announced title gets its name or its year. Series share names, so the year tells them apart.
    ...(title === ""
      ? {}
      : {
          preview: {
            title: filmTitle(title, record["Year"] ?? ""),
            site: SITE_NAMES.imdb,
          },
        }),
    ...(rank === undefined ? {} : { rank }),
    ...(addedToSourceAt === undefined ? {} : { addedToSourceAt }),
    ...(ownRating === undefined
      ? {}
      : { ownRating, ...(ownRatedAt === undefined ? {} : { ownRatedAt }) }),
  };
}

/** Why a file of `kind` can't refresh a Source with this config, or undefined when it can. */
function refusal(
  kind: ImdbExportKind,
  config: Source["config"],
): string | undefined {
  if (config[IMDB_EXPORT_KEY] === kind) return undefined;
  return kind === "ratings" ? RATINGS_FOR_A_LIST : LIST_FOR_RATINGS;
}

/**
 * Reads an export. Throws, with a message to show as is, when it is another file, holds no title, or stops within
 * a row: a refresh from a partial download would remove the titles it lacks. A cut between two rows, or
 * in the last field of one, can't be told, unless that field is quoted.
 */
async function read(file: File): Promise<SingleSourceFile> {
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === undefined) throw new Error(NOT_AN_IMDB_EXPORT);
  const [first = [], ...records] = parseCsv(text);
  const header = first.map((column) => column.trim());
  const kind = exportKindOf(header);
  if (kind === undefined) throw new Error(NOT_AN_IMDB_EXPORT);
  if (hasOpenQuote(text) || isCutShort(header, records))
    throw new Error(CUT_SHORT);
  const rows = withHeader(header, records)
    .map((record) => titleRow(record, kind))
    .filter((row) => row !== undefined);
  if (rows.length === 0) throw new Error(NO_TITLES);
  return {
    holds: "one",
    name: (state) => distinctName(state, EXPORT_KINDS[kind].name),
    detected: EXPORT_KINDS[kind].detected,
    config: { [IMDB_EXPORT_KEY]: kind },
    rows,
    refusal: (config) => refusal(kind, config),
  };
}

export const imdbAdapter: SourceAdapter = {
  kind: "imdb-csv",
  label: "IMDb export (CSV)",
  about:
    "Imports your watchlist, one of your lists or your ratings, with the ratings you gave.",
  refreshes:
    "Refreshes only when you upload a newer CSV file from its Pile's menu.",
  fields: [],
  itemType: "film",
  sharedMetadata: true,
  upload: true,
  file: {
    label: "IMDb export CSV",
    accept: ".csv,text/csv",
    hint: HOW_TO_EXPORT,
    refreshLabel: "Refresh from an IMDb export…",
    read,
  },
  describe: (config) => ({
    label: "IMDb export of",
    value:
      EXPORT_KINDS[config[IMDB_EXPORT_KEY] === "ratings" ? "ratings" : "list"]
        .value,
  }),
  // The name follows the kind of export, once a file is picked.
  defaultName: () => "",
  fetch: () =>
    Promise.reject(
      new Error("Upload a newer IMDb export from this Pile's menu."),
    ),
};
