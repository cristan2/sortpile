// The Goodreads Source (§6 `goodreads-csv`): the shelves of a library export, read in the browser. Nothing is
// fetched from Goodreads (ADR 0004), so only a newer export refreshes it (§4.4).
import type { Source, State } from "@sortpile/core";
import type {
  MultiSourceFile,
  SourceAdapter,
  SourceFilePart,
  UploadRefresh,
} from "./adapter.ts";
import { decodeText } from "./decodeText.ts";
import {
  HOW_TO_EXPORT,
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

/** The export's shelves that aren't Sources yet. */
function newShelves(
  state: State,
  books: readonly GoodreadsBook[],
): SourceFilePart[] {
  const taken = new Set(
    goodreadsSources(state).map((source) => source.config[GOODREADS_SHELF_KEY]),
  );
  return shelvesOf(books)
    .filter(({ id }) => !taken.has(id))
    .map(({ id, name, count }) => {
      const config = { [GOODREADS_SHELF_KEY]: id };
      return {
        id,
        label: `${name} (${count} ${count === 1 ? "book" : "books"})`,
        kind: KIND,
        name: sourceName(config),
        config,
        rows: () => shelfRows(books, id),
      };
    });
}

/**
 * What an uploaded export does: it refreshes every Goodreads Source, as it doesn't name its member. One whose
 * shelf it lacks keeps its Pile and gets the message.
 */
function planRefresh(
  state: State,
  books: readonly GoodreadsBook[],
): UploadRefresh {
  const refreshes: UploadRefresh["refreshes"][number][] = [];
  const errors: UploadRefresh["errors"][number][] = [];
  for (const { id: sourceId, config } of goodreadsSources(state)) {
    try {
      refreshes.push({
        sourceId,
        rows: shelfRows(books, config[GOODREADS_SHELF_KEY] ?? ""),
      });
    } catch (error) {
      errors.push({
        sourceId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { refreshes, errors, accepted: true };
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
    confirmRefresh: true,
    newParts: (state) => newShelves(state, books),
    refresh: (state) => planRefresh(state, books),
  };
}

export const goodreadsAdapter: SourceAdapter = {
  kind: KIND,
  label: "Goodreads export (CSV)",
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
