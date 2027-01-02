import { parseLines, type SourceRow } from "@sortpile/core";
import { REFRESHES_BY_FETCH, type SourceAdapter } from "./adapter.ts";

/** A line starting with this makes the fetch fail, with the rest of the line as its message. */
export const FAKE_FAILURE_PREFIX = "!fail ";

/**
 * Ends a URL line with a `catalogQuery` (§5.5.4), as a Letterboxd export row brings one:
 * `https://boxd.it/x | Arrival | 2016`.
 */
export const FAKE_QUERY_SEPARATOR = " | ";

/** Reads a URL line's ` | title | year` ending into the row's `catalogQuery`. */
function withQuery(row: SourceRow): SourceRow {
  if (row.targetUrl === undefined) return row;
  const [targetUrl = "", title, year, ...rest] =
    row.targetUrl.split(FAKE_QUERY_SEPARATOR);
  const parsedYear = Number(year);
  if (
    title === undefined ||
    rest.length > 0 ||
    title.trim() === "" ||
    !Number.isInteger(parsedYear)
  )
    return row;
  return {
    targetUrl: targetUrl.trim(),
    catalogQuery: { title: title.trim(), year: parsedYear },
  };
}

/**
 * The development-only `fake` Source (T5): its rows are the lines typed into its one field, read as
 * an add box reads them (§7.4), a URL line optionally ending in a `catalogQuery`
 * (`FAKE_QUERY_SEPARATOR`). It lets Sources be tried, and tested end to end, without a service.
 */
export const fakeAdapter: SourceAdapter = {
  kind: "fake",
  label: "Fake (development)",
  about: "Makes an Item of each row typed below.",
  refreshes: REFRESHES_BY_FETCH,
  fields: [{ key: "rows", label: "Rows", multiline: true }],
  defaultName: () => "Fake source",
  fetch(config) {
    const text = config["rows"] ?? "";
    const failure = text
      .split(/\r\n|\r|\n/)
      .find((line) => line.startsWith(FAKE_FAILURE_PREFIX));
    if (failure !== undefined)
      return Promise.reject(
        new Error(failure.slice(FAKE_FAILURE_PREFIX.length)),
      );
    return Promise.resolve<SourceRow[]>(parseLines(text).map(withQuery));
  },
};
