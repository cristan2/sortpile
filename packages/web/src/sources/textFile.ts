// The `text-file` Source (§6): a text file with one Item per line, read in the browser.
import { MAX_NAME_LENGTH, parseLines } from "@sortpile/core";
import type { SourceAdapter } from "./adapter.ts";
import { decodeText } from "./decodeText.ts";

/** The config key of the name of the file the Source was added from. */
export const TEXT_FILE_NAME_KEY = "file";

/** The suggested name of a Source whose file name is only an extension. */
const DEFAULT_NAME = "Text file";

const HOW_TO_MAKE_ONE =
  "Save your list as a plain text file (.txt, UTF-8) with one link or title per line, and upload that.";
export const NOT_A_TEXT_FILE = `This file isn't readable as text. ${HOW_TO_MAKE_ONE}`;
export const NO_LINES = `This file has no lines to import. ${HOW_TO_MAKE_ONE}`;

/** A file's name without its extension, as the name of its Source. */
function sourceName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]*$/, "")
      .trim()
      .slice(0, MAX_NAME_LENGTH) || DEFAULT_NAME
  );
}

export const textFileAdapter: SourceAdapter = {
  kind: "text-file",
  label: "Text file",
  about: "Makes an Item of each line of the file, a link or a title.",
  refreshes:
    "Refreshes only when you upload a newer file from its Pile's menu.",
  fields: [],
  upload: true,
  file: {
    label: "Text file, one link or title per line",
    accept: ".txt,text/plain",
    refreshLabel: "Refresh from a text file…",
    async read(file) {
      const text = decodeText(new Uint8Array(await file.arrayBuffer()));
      if (text === undefined) throw new Error(NOT_A_TEXT_FILE);
      const rows = parseLines(text);
      if (rows.length === 0) throw new Error(NO_LINES);
      return {
        holds: "one",
        name: () => sourceName(file.name),
        config: { [TEXT_FILE_NAME_KEY]: file.name },
        rows,
      };
    },
  },
  describe: (config) => ({
    label: "Added from",
    value: config[TEXT_FILE_NAME_KEY] ?? "a text file",
  }),
  // The file's name is suggested once one is picked.
  defaultName: () => "",
  fetch: () =>
    Promise.reject(
      new Error("Upload a newer text file from this Pile's menu."),
    ),
};
