import { readFileSync } from "node:fs";
import {
  apply,
  duplicateKeys,
  emptyState,
  sequentialIds,
  toBackup,
  type CatalogEntry,
  type Operation,
  type State,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { itemsWithEntries } from "../catalog/items.ts";
import { needsPreview } from "../previews/items.ts";
import type { SingleSourceFile } from "./adapter.ts";
import {
  CUT_SHORT,
  imdbAdapter,
  LIST_FOR_RATINGS,
  NO_TITLES,
  NOT_AN_IMDB_EXPORT,
  RATINGS_FOR_A_LIST,
} from "./imdb.ts";

/** Made-up exports, in the real columns. */
const fixture = (name: string) =>
  readFileSync(
    new URL(`../../test/fixtures/imdb/${name}.csv`, import.meta.url),
    "utf8",
  );
const LIST = fixture("list");
const RATINGS = fixture("ratings");
const url = (id: string) => `https://www.imdb.com/title/${id}/`;
const day = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** An export with the header of `like` and the given rows, whose other columns are blank. */
function exportOf(like: string, ...rows: Record<string, string>[]): string {
  const header = like.slice(0, like.indexOf("\n"));
  return [
    header,
    ...rows.map((row) =>
      header
        .split(",")
        .map((column) => row[column] ?? "")
        .join(","),
    ),
  ].join("\n");
}

async function read(
  content: BlobPart,
  name = "0b9c5f0e.csv",
): Promise<SingleSourceFile> {
  const file = await imdbAdapter.file!.read(new File([content], name));
  if (file.holds !== "one") throw new Error("An IMDb export is one Source.");
  return file;
}

function added(file: SingleSourceFile): State {
  const operation: Operation = {
    kind: "addSource",
    source: {
      kind: "imdb-csv",
      name: file.name(emptyState()),
      config: file.config,
      type: imdbAdapter.itemType!,
      useSharedMetadata: imdbAdapter.sharedMetadata!,
    },
    rows: file.rows,
  };
  return apply(emptyState(), operation, {
    newId: sequentialIds(),
    now: () => day("2026-04-01"),
  }).state;
}

describe("imdbAdapter", () => {
  it("reads a list's titles with their rank, title, dates and Own rating", async () => {
    const { rows, config } = await read(LIST);
    expect(config).toEqual({ export: "list" });
    expect(rows).toEqual([
      {
        targetUrl: url("tt0113277"),
        preview: { title: "Heat (1995)", site: "IMDb" },
        rank: 1,
        addedToSourceAt: day("2026-01-03"),
        ownRating: 90,
        ownRatedAt: day("2026-02-14"),
      },
      {
        targetUrl: url("tt0052520"),
        preview: { title: "The Twilight Zone (1959)", site: "IMDb" },
        rank: 2,
        addedToSourceAt: day("2026-01-04"),
      },
      {
        targetUrl: url("tt0067023"),
        preview: { title: "Duel (1971)", site: "IMDb" },
        rank: 3,
        addedToSourceAt: day("2026-01-06"),
      },
      {
        targetUrl: url("tt0122690"),
        preview: { title: "Ronin (1998)", site: "IMDb" },
        rank: 4,
        addedToSourceAt: day("2026-01-07"),
      },
    ]);
  });

  it("reads the ratings in row order, unranked, added on the day they were rated", async () => {
    const { rows, config } = await read(RATINGS);
    expect(config).toEqual({ export: "ratings" });
    expect(rows.map((row) => row.targetUrl)).toEqual(
      ["tt0122690", "tt0052520", "tt0113277"].map(url),
    );
    expect(rows.map((row) => row.ownRating)).toEqual([70, 100, 90]);
    expect(rows[0]).toEqual({
      targetUrl: url("tt0122690"),
      preview: { title: "Ronin (1998)", site: "IMDb" },
      addedToSourceAt: day("2026-03-02"),
      ownRating: 70,
      ownRatedAt: day("2026-03-02"),
    });
  });

  it("finds the columns by name, wherever they are and whatever the file is called", async () => {
    const reordered = "Title,Year,Const,Position\nHeat,1995,tt0113277,3\n";
    const file = await read(`\ufeff${reordered}`, "ratings.csv");
    expect(file.config).toEqual({ export: "list" });
    expect(file.rows).toEqual([
      {
        targetUrl: url("tt0113277"),
        preview: { title: "Heat (1995)", site: "IMDb" },
        rank: 3,
      },
    ]);
  });

  it("skips a row that isn't a title's, and leaves the year out when there is none", async () => {
    const { rows } = await read(
      exportOf(
        LIST,
        { Position: "1", Const: "nm0000134", Title: "Someone" },
        { Position: "2", Const: "tt0000001", Title: "Undated" },
      ),
    );
    expect(rows).toEqual([
      {
        targetUrl: url("tt0000001"),
        preview: { title: "Undated", site: "IMDb" },
        rank: 2,
      },
    ]);
  });

  it("numbers the suggested name when a Source has it already", async () => {
    const list = await read(LIST);
    const ratings = await read(RATINGS);
    expect(list.name(emptyState())).toBe("IMDb list");
    expect(ratings.name(emptyState())).toBe("IMDb ratings");
    const state = added(list);
    expect(list.name(state)).toBe("IMDb list (2)");
    expect(ratings.name(state)).toBe("IMDb ratings");
  });

  it("refuses to refresh a Source of the other kind of export", async () => {
    const list = await read(LIST);
    const ratings = await read(RATINGS);
    expect(list.refusal!(list.config)).toBeUndefined();
    expect(ratings.refusal!(ratings.config)).toBeUndefined();
    expect(ratings.refusal!(list.config)).toBe(RATINGS_FOR_A_LIST);
    expect(list.refusal!(ratings.config)).toBe(LIST_FOR_RATINGS);
  });

  it.each([
    ["an empty file", "", NOT_AN_IMDB_EXPORT],
    ["another CSV file", "Date,Name\n2026-01-01,Heat\n", NOT_AN_IMDB_EXPORT],
    [
      "a CSV file with only some of the columns",
      "Const,Title\ntt0113277,Heat\n",
      NOT_AN_IMDB_EXPORT,
    ],
    [
      "a binary file",
      new Uint8Array([0x50, 0x4b, 3, 4, 0]),
      NOT_AN_IMDB_EXPORT,
    ],
    ["a list with no rows", exportOf(LIST), NO_TITLES],
    ["ratings with no rows", exportOf(RATINGS), NO_TITLES],
    [
      "a list of no titles",
      exportOf(LIST, { Position: "1", Const: "nm0000134" }),
      NO_TITLES,
    ],
    ["a list cut short", LIST.slice(0, LIST.indexOf(",Movie,7.2")), CUT_SHORT],
    [
      "ratings cut short",
      RATINGS.slice(0, -'Drama",700000,1995-12-15,Michael Mann\n'.length),
      CUT_SHORT,
    ],
    [
      "ratings cut short in a quoted last field",
      `${exportOf(RATINGS, { Const: "tt0113277", Title: "Heat" })}"Michael Mann, Some`,
      CUT_SHORT,
    ],
  ])("refuses %s", async (_, content, message) => {
    await expect(read(content)).rejects.toThrow(message);
  });

  it("stores neither the notes nor the site's average", async () => {
    const stored = toBackup(added(await read(LIST)));
    expect(stored).toContain("The Twilight Zone (1959)");
    expect(stored).not.toContain("made-up note");
    expect(stored).not.toContain("8.3");
  });

  it("looks every title up by its id, and fetches no IMDb page", async () => {
    for (const item of Object.values(added(await read(LIST)).items)) {
      expect(item.type).toBe("film");
      expect(item.metadataMode).toBe("catalog");
      expect(needsPreview(item, Number.MAX_SAFE_INTEGER, 0)).toBe(false);
    }
  });

  it("takes a title's new name and year from a newer export", async () => {
    const id = "tt0000001";
    const before = added(
      await read(exportOf(LIST, { Const: id, Title: "Untitled Project" })),
    );
    const { rows } = await read(
      exportOf(LIST, { Const: id, Title: "Its Name", Year: "2027" }),
    );
    const { state } = apply(
      before,
      {
        kind: "refreshSource",
        sourceId: Object.keys(before.sources)[0]!,
        rows,
      },
      { newId: sequentialIds("b"), now: () => day("2026-05-01") },
    );
    const [item] = Object.values(state.items);
    expect(item?.preview?.title).toBe("Its Name (2027)");
  });

  it("makes a film a Duplicate of its Letterboxd Item once both have a catalog entry", async () => {
    let state = added(await read(LIST));
    state = apply(
      state,
      {
        kind: "addSource",
        source: {
          kind: "letterboxd-zip",
          name: "Watchlist",
          config: {},
          type: "film",
          useSharedMetadata: true,
        },
        rows: [
          {
            targetUrl: "https://boxd.it/2bg8",
            catalogQuery: { title: "Heat", year: 1995 },
          },
        ],
      },
      { newId: sequentialIds("b"), now: () => 1 },
    ).state;
    const entry: CatalogEntry = {
      catalog: "tmdb",
      id: "949",
      url: "https://www.themoviedb.org/movie/949",
    };
    const matched = Object.values(
      itemsWithEntries(
        state,
        new Map([
          ["imdb:tt0113277", entry],
          ["title:1995:heat", entry],
        ]),
      ),
    );
    expect(matched).toHaveLength(2);
    const [a, b] = matched.map(duplicateKeys);
    expect(a!.some((key) => b!.includes(key))).toBe(true);
  });
});
