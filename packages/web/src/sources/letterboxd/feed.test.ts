import type { LetterboxdDiaryResponse } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { createLetterboxdDiaryAdapter } from "../letterboxd.ts";
import { parseDate } from "../date.ts";
import { diaryRank, diaryRows } from "./export.ts";
import { feedRow } from "./feed.ts";

const ARRIVAL = {
  title: "Arrival",
  year: 2016,
  url: "https://letterboxd.com/film/arrival-2016/",
  watchedAt: "2026-12-07",
  tmdbId: 329865,
  memberRating: "4.5",
  ratedOn: "2026-12-08",
  memberLike: true,
};

describe("feedRow", () => {
  it("gives a feed film its page, preview, catalog query, exact catalog entry and rank", () => {
    expect(feedRow(ARRIVAL)).toEqual({
      targetUrl: "https://letterboxd.com/film/arrival-2016/",
      preview: { title: "Arrival (2016)", site: "Letterboxd" },
      catalogQuery: { title: "Arrival", year: 2016 },
      catalogEntry: {
        catalog: "tmdb",
        id: "329865",
        url: "https://www.themoviedb.org/movie/329865",
      },
      rank: diaryRank(parseDate("2026-12-07")!),
      addedToSourceAt: parseDate("2026-12-07"),
      ownRating: 90,
      ownRatedAt: parseDate("2026-12-08"),
      liked: true,
    });
  });

  it("leaves out the catalog entry of a film without a TMDB id", () => {
    const { title, year, url, watchedAt } = ARRIVAL;
    expect(
      feedRow({ title, year, url, watchedAt, memberLike: false }),
    ).not.toHaveProperty("catalogEntry");
  });

  it("leaves out the Own rating and like of an unrated film the member doesn't like", () => {
    const { title, year, url, watchedAt } = ARRIVAL;
    const row = feedRow({ title, year, url, watchedAt, memberLike: false });
    expect(row).not.toHaveProperty("ownRating");
    expect(row).not.toHaveProperty("ownRatedAt");
    expect(row).not.toHaveProperty("liked");
  });

  it("ranks a film as an export row of the same latest watched date", () => {
    const watched =
      "Date,Name,Year,Letterboxd URI\n2026-12-08,Arrival,2016,https://boxd.it/aa\n";
    const diary =
      "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-12-08,Arrival,2016,https://boxd.it/x,,,,2026-12-07\n";
    expect(diaryRows(watched, diary)[0]?.rank).toBe(feedRow(ARRIVAL).rank);
  });
});

describe("the diary adapter", () => {
  it("tops up from the member's feed through the server", async () => {
    const asked: string[] = [];
    const body: LetterboxdDiaryResponse = { items: [ARRIVAL] };
    const adapter = createLetterboxdDiaryAdapter((input) => {
      asked.push(String(input));
      return Promise.resolve(Response.json(body));
    });
    expect(adapter.topUp).toBe(true);
    expect(adapter.upload).toBe(false);
    const rows = await adapter.fetch({
      file: "watched.csv",
      username: "filmfan_demo",
    });
    expect(asked).toEqual(["/api/letterboxd/diary?user=filmfan_demo"]);
    expect(rows).toEqual([feedRow(ARRIVAL)]);
  });

  it("rejects with the server's message", async () => {
    const adapter = createLetterboxdDiaryAdapter(() =>
      Promise.resolve(
        Response.json(
          { error: 'Letterboxd has no member called "x".' },
          { status: 404 },
        ),
      ),
    );
    await expect(adapter.fetch({ username: "x" })).rejects.toThrow(
      'Letterboxd has no member called "x".',
    );
  });
});
