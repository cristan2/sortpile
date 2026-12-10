import { describe, expect, it } from "vitest";
import { fakeAdapter } from "./fake.ts";

describe("fakeAdapter", () => {
  it("reads one row per line, URLs and texts", async () => {
    expect(
      await fakeAdapter.fetch({ rows: " Hades \n\nhttps://example.com/a" }),
    ).toEqual([{ text: "Hades" }, { targetUrl: "https://example.com/a" }]);
    expect(await fakeAdapter.fetch({})).toEqual([]);
  });

  it("reads a URL line's title and year into its catalogQuery", async () => {
    expect(
      await fakeAdapter.fetch({
        rows: [
          "https://boxd.it/a | Arrival | 2016",
          "https://boxd.it/b | No year",
          "Plain | text | 1",
        ].join("\n"),
      }),
    ).toEqual([
      {
        targetUrl: "https://boxd.it/a",
        catalogQuery: { title: "Arrival", year: 2016 },
      },
      { targetUrl: "https://boxd.it/b | No year" },
      { text: "Plain | text | 1" },
    ]);
  });

  it("fails with the message of a !fail line", async () => {
    await expect(
      fakeAdapter.fetch({ rows: "a\n!fail The service is down." }),
    ).rejects.toThrow("The service is down.");
  });
});
