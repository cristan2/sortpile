import { readFileSync } from "node:fs";
import { apply, emptyState, sequentialIds, type State } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv.ts";
import { parseDate } from "../date.ts";
import {
  diaryRows,
  exportChoices,
  letterboxdRows,
  listRows,
  NOT_AN_EXPORT,
  parseList,
  readExport,
  watchlistRows,
  type LetterboxdExport,
} from "./export.ts";
import { newChoices, planExportRefresh } from "./refresh.ts";
import { unzipCsvFiles } from "./zip.ts";

/** F1's fixture export of the invented member `filmfan_demo`. */
const fixture = (): LetterboxdExport =>
  readExport(
    unzipCsvFiles(
      readFileSync(
        new URL(
          "../../../test/fixtures/letterboxd/export.zip",
          import.meta.url,
        ),
      ),
    ),
  );

const titles = (rows: readonly { preview?: { title: string } }[]) =>
  rows.map((row) => row.preview?.title);

describe("parseCsv", () => {
  it("keeps commas, doubled quotes and line breaks in quoted fields", () => {
    expect(parseCsv('a,"b, c","say ""hi""","one\r\ntwo"\r\n,x\r\n')).toEqual([
      ["a", "b, c", 'say "hi"', "one\r\ntwo"],
      ["", "x"],
    ]);
  });

  it("reads a blank line as one empty field, and LF line ends too", () => {
    expect(parseCsv("a\n\nb")).toEqual([["a"], [""], ["b"]]);
  });
});

describe("parseList", () => {
  it("skips the header block, even when its description spans lines", () => {
    const list = parseList(
      [
        "Letterboxd list export v7",
        "Date,Name,Tags,URL,Description",
        '2024-04-03,My list,,https://boxd.it/x,"Line one',
        "",
        'Line three"',
        "",
        "Position,Name,Year,URL,Description",
        "1,Heat,1995,https://boxd.it/a,",
        "",
      ].join("\r\n"),
    );
    expect(list.name).toBe("My list");
    expect(list.rows).toEqual([
      {
        Position: "1",
        Name: "Heat",
        Year: "1995",
        URL: "https://boxd.it/a",
        Description: "",
      },
    ]);
  });
});

describe("the fixture export", () => {
  it("names its member and offers the watchlist, the diary and each list by name", () => {
    const exp = fixture();
    expect(exp.username).toBe("filmfan_demo");
    expect(
      exportChoices(exp).map((c) => [c.label, c.kind, c.name, c.config]),
    ).toEqual([
      [
        "Watchlist",
        "letterboxd-zip",
        "Letterboxd watchlist: filmfan_demo",
        { file: "watchlist.csv", username: "filmfan_demo" },
      ],
      [
        "Diary",
        "letterboxd-diary",
        "Letterboxd diary: filmfan_demo",
        {
          file: "watched.csv",
          diaryFile: "diary.csv",
          username: "filmfan_demo",
        },
      ],
      [
        "Cornetto trilogy",
        "letterboxd-zip",
        "Letterboxd list: Cornetto trilogy",
        {
          file: "lists/cornetto-trilogy.csv",
          username: "filmfan_demo",
          list: "Cornetto trilogy",
        },
      ],
      [
        "To rewatch",
        "letterboxd-zip",
        "Letterboxd list: To rewatch",
        {
          file: "lists/to-rewatch.csv",
          username: "filmfan_demo",
          list: "To rewatch",
        },
      ],
    ]);
  });

  it("maps the watchlist in row order, with previews, catalog queries and dates", () => {
    const rows = watchlistRows(fixture().files.get("watchlist.csv")!);
    expect(titles(rows)).toEqual([
      "Spirited Away (2001)",
      "Amélie (2001)",
      "Blade Runner (1982)",
      "Oppenheimer (2023)",
      "Everything Everywhere All at Once (2022)",
    ]);
    expect(rows[0]).toEqual({
      targetUrl: "https://boxd.it/2bK6",
      preview: { title: "Spirited Away (2001)", site: "Letterboxd" },
      catalogQuery: { title: "Spirited Away", year: 2001 },
      addedToSourceAt: Date.UTC(2021, 2, 2),
    });
  });

  it("ranks a list's rows by Position", () => {
    const rows = listRows(fixture().files.get("lists/cornetto-trilogy.csv")!);
    expect(rows.map((row) => [row.rank, row.targetUrl])).toEqual([
      [1, "https://boxd.it/1Rk2"],
      [2, "https://boxd.it/1Ttg"],
      [3, "https://boxd.it/4p8U"],
    ]);
  });

  it("takes the diary from watched.csv, ranked by the latest watched date, films without one unranked", () => {
    const exp = fixture();
    const rows = diaryRows(
      exp.files.get("watched.csv")!,
      exp.files.get("diary.csv")!,
    );
    const ranked = [...rows]
      .filter((row) => row.rank !== undefined)
      .sort((a, b) => a.rank! - b.rank!);
    expect(titles(ranked)).toEqual([
      // Dune's rewatch on 2026-12-05 is its latest.
      "Dune (2021)",
      "The World's End (2013)",
      "Hot Fuzz (2007)",
      "Shaun of the Dead (2004)",
      "The Thing (2011)",
      "Crouching Tiger, Hidden Dragon (2000)",
      "The Thing (1982)",
    ]);
    // Watched without a diary entry, and diary URIs (entries, not films) never used.
    expect(titles(rows.filter((row) => row.rank === undefined))).toEqual([
      "Pulp Fiction (1994)",
    ]);
    expect(rows.find((r) => r.preview?.title === "Dune (2021)")).toMatchObject({
      targetUrl: "https://boxd.it/c9cW",
    });
  });

  it("gives every Letterboxd Source's films the member's Own rating and like, from ratings.csv and likes/films.csv", () => {
    const exp = fixture();
    const own = (kind: "letterboxd-zip" | "letterboxd-diary", file: string) =>
      Object.fromEntries(
        letterboxdRows(kind, { file, diaryFile: "diary.csv" }, exp).map(
          (row) => [
            row.preview?.title,
            [row.ownRating, row.ownRatedAt, row.liked],
          ],
        ),
      );
    // An unrated film is dated by the export's latest day, ratings.csv's Dune.
    const asOf = Date.UTC(2026, 11, 6);
    expect(own("letterboxd-zip", "lists/cornetto-trilogy.csv")).toEqual({
      "Shaun of the Dead (2004)": [undefined, asOf, true],
      "Hot Fuzz (2007)": [70, Date.UTC(2025, 5, 14), undefined],
      "The World's End (2013)": [undefined, asOf, undefined],
    });
    expect(own("letterboxd-zip", "lists/to-rewatch.csv")).toMatchObject({
      "The Thing (1982)": [90, Date.UTC(2023, 1, 11), undefined],
    });
    const diary = own("letterboxd-diary", "watched.csv");
    expect(diary).toMatchObject({
      // ratings.csv's, by the film's link; not diary.csv's 4 of the first viewing.
      "Dune (2021)": [90, Date.UTC(2026, 11, 6), undefined],
      "The Thing (2011)": [40, Date.UTC(2023, 7, 20), undefined],
      "Shaun of the Dead (2004)": [undefined, asOf, true],
      "Pulp Fiction (1994)": [undefined, asOf, undefined],
    });
    // Unrated and unliked films carry neither, not even as undefined: only the day they were unrated.
    const pulp = letterboxdRows(
      "letterboxd-diary",
      { file: "watched.csv", diaryFile: "diary.csv" },
      exp,
    ).find((row) => row.preview?.title === "Pulp Fiction (1994)")!;
    expect(Object.keys(pulp)).not.toContain("ownRating");
    expect(Object.keys(pulp)).not.toContain("liked");
    expect(
      letterboxdRows("letterboxd-zip", { file: "watchlist.csv" }, exp).some(
        (row) => row.ownRating !== undefined || row.liked !== undefined,
      ),
    ).toBe(false);
  });

  it("gives every Letterboxd Source's films the User tags of their diary entries, by name and year", () => {
    const exp = fixture();
    const tags = (kind: "letterboxd-zip" | "letterboxd-diary", file: string) =>
      Object.fromEntries(
        letterboxdRows(kind, { file, diaryFile: "diary.csv" }, exp).map(
          (row) => [row.preview?.title, row.userTags],
        ),
      );
    // Dune's two entries, "cinema, imax" and "cinema, rewatch", each tag once.
    expect(tags("letterboxd-diary", "watched.csv")).toMatchObject({
      "Dune (2021)": ["cinema", "imax", "rewatch"],
      "Hot Fuzz (2007)": ["comedy", "w/ friends"],
      "The Thing (1982)": undefined,
      "Pulp Fiction (1994)": undefined,
    });
    expect(tags("letterboxd-zip", "lists/cornetto-trilogy.csv")).toEqual({
      "Shaun of the Dead (2004)": undefined,
      "Hot Fuzz (2007)": ["comedy", "w/ friends"],
      "The World's End (2013)": undefined,
    });
    // A film with no diary entry brings none, not even as undefined.
    const pulp = letterboxdRows(
      "letterboxd-diary",
      { file: "watched.csv", diaryFile: "diary.csv" },
      exp,
    ).find((row) => row.preview?.title === "Pulp Fiction (1994)")!;
    expect(Object.keys(pulp)).not.toContain("userTags");
  });

  it("reads an export without ratings.csv or likes/films.csv as having none", () => {
    const exp = fixture();
    const files = new Map(exp.files);
    files.delete("ratings.csv");
    files.delete("likes/films.csv");
    const rows = letterboxdRows(
      "letterboxd-zip",
      { file: "lists/cornetto-trilogy.csv" },
      { ...exp, files },
    );
    expect(
      rows.some(
        (row) => row.ownRating !== undefined || row.liked !== undefined,
      ),
    ).toBe(false);
  });

  it("skips rows with no URL, and leaves a row without a year with no catalog query", () => {
    const rows = watchlistRows(
      "Date,Name,Year,Letterboxd URI\r\n2020-01-01,Gone,2000,\r\n2020-01-02,Undated,,https://boxd.it/u\r\n",
    );
    expect(rows).toEqual([
      {
        targetUrl: "https://boxd.it/u",
        preview: { title: "Undated", site: "Letterboxd" },
        addedToSourceAt: Date.UTC(2020, 0, 2),
      },
    ]);
  });

  it("gives no catalog query for a year the catalog match refuses", () => {
    const rows = watchlistRows(
      "Date,Name,Year,Letterboxd URI\r\n2020-01-01,Zero,0,https://boxd.it/z\r\n2020-01-01,Far,10000,https://boxd.it/f\r\n2020-01-01,Odd,19x9,https://boxd.it/o\r\n2020-01-01,First,1,https://boxd.it/1\r\n",
    );
    expect(rows.map((row) => row.catalogQuery)).toEqual([
      undefined,
      undefined,
      undefined,
      { title: "First", year: 1 },
    ]);
  });

  it("refuses to refresh the diary from an export without diary.csv", () => {
    const exp = fixture();
    const files = new Map(exp.files);
    files.delete("diary.csv");
    const config = {
      file: "watched.csv",
      diaryFile: "diary.csv",
      username: "u",
    };
    expect(() =>
      letterboxdRows("letterboxd-diary", config, { ...exp, files }),
    ).toThrow("This export has no diary.");
    expect(
      exportChoices({ ...exp, files }).map((choice) => choice.label),
    ).not.toContain("Diary");
  });

  it("says which file a newer export lacks", () => {
    const exp: LetterboxdExport = { ...fixture(), files: new Map() };
    expect(() =>
      letterboxdRows(
        "letterboxd-zip",
        { file: "lists/x.csv", username: "u", list: "Old" },
        exp,
      ),
    ).toThrow("This export has no list Old.");
  });

  it("refuses files that aren't an export", () => {
    expect(() => readExport(new Map())).toThrow(NOT_AN_EXPORT);
    expect(() => unzipCsvFiles(new Uint8Array([1, 2, 3]))).toThrow(
      NOT_AN_EXPORT,
    );
  });

  it("parses dates as midnight UTC, and nothing else", () => {
    expect(parseDate("2024-04-02")).toBe(Date.UTC(2024, 3, 2));
    expect(parseDate("April 2")).toBeUndefined();
    expect(parseDate("2026-02-31")).toBeUndefined();
    expect(parseDate("2026-13-01")).toBeUndefined();
  });
});

describe("refresh by upload", () => {
  const ctx = { newId: sequentialIds("id"), now: () => 1 };

  /** A State with the export's watchlist and one list as Sources, plus another member's list. */
  function withSources(): { state: State; ids: string[] } {
    const exp = fixture();
    const [watchlist, cornetto] = exportChoices(exp).filter(
      (c) => c.label !== "Diary" && c.label !== "To rewatch",
    );
    let state = emptyState();
    const ids: string[] = [];
    for (const choice of [watchlist!, cornetto!]) {
      const result = apply(
        state,
        {
          kind: "addSource",
          source: {
            kind: choice.kind,
            name: choice.name,
            config: choice.config,
          },
          rows: letterboxdRows(choice.kind, choice.config, exp),
        },
        ctx,
      );
      state = result.state;
      ids.push(result.createdIds[0]!);
    }
    const other = apply(
      state,
      {
        kind: "addSource",
        source: {
          kind: "letterboxd-zip",
          name: "Theirs",
          config: { file: "watchlist.csv", username: "someone_else" },
        },
        rows: [],
      },
      ctx,
    );
    ids.push(other.createdIds[0]!);
    return { state: other.state, ids };
  }

  it("refreshes every Source of the member, whatever the username's case, and offers the files that aren't Sources", () => {
    const { state, ids } = withSources();
    const exp = { ...fixture(), username: "FilmFan_Demo" };
    const plan = planExportRefresh(state, ids[1]!, exp);
    expect(plan.errors).toEqual([]);
    expect(plan.refreshes.map((r) => [r.sourceId, r.rows.length])).toEqual([
      [ids[0], 5],
      [ids[1], 3],
    ]);
    expect(newChoices(state, exp).map((c) => c.label)).toEqual([
      "Diary",
      "To rewatch",
    ]);
  });

  it("refuses another member's export, and marks a Source whose file is missing", () => {
    const { state, ids } = withSources();
    const refused = planExportRefresh(state, ids[0]!, {
      ...fixture(),
      username: "stranger",
    });
    expect(refused.refreshes).toEqual([]);
    expect(refused.accepted).toBe(false);
    expect(refused.errors).toEqual([
      {
        sourceId: ids[0],
        message:
          "This export belongs to stranger, not filmfan_demo. Upload filmfan_demo's export to refresh this Source.",
      },
    ]);

    const exp = fixture();
    const files = new Map(exp.files);
    files.delete("lists/cornetto-trilogy.csv");
    const plan = planExportRefresh(state, ids[0]!, { ...exp, files });
    expect(plan.accepted).toBe(true);
    expect(plan.refreshes.map((r) => r.sourceId)).toEqual([ids[0]]);
    expect(plan.errors).toEqual([
      {
        sourceId: ids[1],
        message: "This export has no list Cornetto trilogy.",
      },
    ]);
  });
});
