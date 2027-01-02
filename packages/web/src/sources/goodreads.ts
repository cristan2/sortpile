// The Goodreads Source (§6 `goodreads-csv`): the shelves of a library export, read in the browser. Nothing is
// fetched from Goodreads (ADR 0004), so only a newer export refreshes it (§4.4).
import type { Id, Source, State } from "@sortpile/core";
import type {
  MultiSourceFile,
  RefreshChoice,
  SourceAdapter,
  SourceFilePart,
} from "./adapter.ts";
import { decodeText } from "./decodeText.ts";
import { distinctName } from "./distinctName.ts";
import {
  HOW_TO_EXPORT,
  isBuiltInShelf,
  NOT_A_GOODREADS_EXPORT,
  parseGoodreadsExport,
  shelfName,
  shelfRows,
  shelvesOf,
  type GoodreadsBook,
} from "./goodreads/export.ts";

const KIND = "goodreads-csv";

/** The config key of the shelf a Source holds, by the export's name for it. */
export const GOODREADS_SHELF_KEY = "shelf";

function sourceName(config: Source["config"]): string {
  return `Goodreads: ${shelfName(config[GOODREADS_SHELF_KEY] ?? "")}`;
}

function goodreadsSources(state: State): Source[] {
  return Object.values(state.sources).filter((source) => source.kind === KIND);
}

/**
 * The export's shelves. One that is already a Source is offered too, as the export may be another person's: its
 * second Pile gets a name of its own.
 */
function shelfParts(
  state: State,
  books: readonly GoodreadsBook[],
): SourceFilePart[] {
  const added = new Set(
    goodreadsSources(state).map((source) => source.config[GOODREADS_SHELF_KEY]),
  );
  return shelvesOf(books).map(({ id, name, count }) => {
    const config = { [GOODREADS_SHELF_KEY]: id };
    return {
      id,
      label: `${name} (${count} ${count === 1 ? "book" : "books"})`,
      kind: KIND,
      name: distinctName(state, sourceName(config)),
      config,
      ...(added.has(id) ? { added: true } : {}),
      rows: () => shelfRows(books, id),
    };
  });
}

/**
 * The Goodreads Sources an uploaded export could refresh: all of them, as it doesn't name its member. No book on
 * a shelf doesn't tell an emptied one from one renamed or deleted, or from another person's or a partial export.
 * Of several Piles of one shelf, it is taken to be for the one it was uploaded to, `uploadedTo`, if any.
 */
function refreshChoices(
  state: State,
  books: readonly GoodreadsBook[],
  uploadedTo: Id,
): RefreshChoice[] {
  const sources = goodreadsSources(state);
  const isShared = (shelf: string) =>
    sources.filter(
      ({ config }) => (config[GOODREADS_SHELF_KEY] ?? "") === shelf,
    ).length > 1;
  return sources.map(({ id: sourceId, config }) => {
    const shelf = config[GOODREADS_SHELF_KEY] ?? "";
    const rows = shelfRows(books, shelf);
    if (rows.length > 0)
      return {
        sourceId,
        rows,
        ...(sourceId !== uploadedTo && isShared(shelf)
          ? {
              shared:
                "another Pile has this shelf too: tick the one this export is for",
            }
          : {}),
      };
    return {
      sourceId,
      rows,
      missing: isBuiltInShelf(shelf)
        ? "this export has no books on it"
        : "not in this export: deleted or renamed at Goodreads?",
    };
  });
}

async function read(file: File): Promise<MultiSourceFile> {
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === undefined) throw new Error(NOT_A_GOODREADS_EXPORT);
  const books = parseGoodreadsExport(text);
  return {
    holds: "several",
    offeredAs: KIND,
    title: "Add shelves from this export",
    partName: { one: "shelf", many: "shelves" },
    parts: (state) => shelfParts(state, books),
    refresh: (state, sourceId) => ({
      choices: refreshChoices(state, books, sourceId),
    }),
  };
}

export const goodreadsAdapter: SourceAdapter = {
  kind: KIND,
  label: "Goodreads export (CSV)",
  about:
    "Imports the shelves you pick, with your ratings, and your own shelves as tags.",
  refreshes:
    "Refreshes only when you upload a newer CSV file from a Pile's menu.",
  fields: [],
  itemType: "book",
  sharedMetadata: true,
  upload: true,
  file: {
    label: "Library export CSV",
    accept: ".csv,text/csv",
    hint: HOW_TO_EXPORT,
    refreshLabel: "Refresh from a library export…",
    read,
  },
  describe: (config) => ({
    label: "Goodreads shelf",
    value: shelfName(config[GOODREADS_SHELF_KEY] ?? "unknown"),
  }),
  defaultName: sourceName,
  fetch: () =>
    Promise.reject(
      new Error("Upload a newer Goodreads export from this Pile's menu."),
    ),
};
