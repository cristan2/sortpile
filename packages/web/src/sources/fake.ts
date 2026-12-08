import { parseLines, type SourceRow } from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";

/** A line starting with this makes the fetch fail, with the rest of the line as its message. */
export const FAKE_FAILURE_PREFIX = "!fail ";

/**
 * The development-only `fake` Source (T5): its rows are the lines typed into its one field, read as
 * an add box reads them (§7.4). It lets Sources be tried, and tested end to end, without a service.
 */
export const fakeAdapter: SourceAdapter = {
  kind: "fake",
  label: "Fake (development)",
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
    return Promise.resolve<SourceRow[]>(parseLines(text));
  },
};
