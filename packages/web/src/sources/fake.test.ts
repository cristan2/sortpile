import { describe, expect, it } from "vitest";
import { fakeAdapter } from "./fake.ts";

describe("fakeAdapter", () => {
  it("reads one row per line, URLs and texts", async () => {
    expect(
      await fakeAdapter.fetch({ rows: " Hades \n\nhttps://example.com/a" }),
    ).toEqual([{ text: "Hades" }, { targetUrl: "https://example.com/a" }]);
    expect(await fakeAdapter.fetch({})).toEqual([]);
  });

  it("fails with the message of a !fail line", async () => {
    await expect(
      fakeAdapter.fetch({ rows: "a\n!fail The service is down." }),
    ).rejects.toThrow("The service is down.");
  });
});
