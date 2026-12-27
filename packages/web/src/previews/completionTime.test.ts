import type { FetchedCompletionTimes, Item } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  completionTimeNote,
  completionTimesText,
  howLongToBeatUrl,
  hoursText,
  parseHours,
} from "./completionTime.ts";
import { factsNotes, previewFacts } from "./face.svelte.ts";

const times: FetchedCompletionTimes = {
  hastily: 16650,
  normally: 37309,
  completely: 97500,
  count: 37,
  gameId: "72",
  fetchedAt: 1,
};
const game = (fields: Partial<Item> = {}): Item =>
  ({
    id: "i1",
    type: "game",
    targetUrl: "https://store.steampowered.com/app/620/",
    catalogEntry: { catalog: "igdb", id: "72", url: "https://x" },
    ...fields,
  }) as Item;
const NOTE =
  "Time to complete, from 37 submissions to IGDB: 4½ h hastily, 10 h normally, 27 h completely";

describe("the completion time in the facts (§7.3)", () => {
  it("comes after the rating, and its note after the rating's", () => {
    const item = game({ completionTimes: times });
    const preview = { rating: 98, ratingLabel: "Very Positive" };
    const facts = previewFacts(item, preview);
    expect(facts).toBe("Steam · ★\u00a098 · 10 h");
    expect(factsNotes(item, preview, facts)).toEqual({
      tooltip: `Very Positive\n${NOTE}`,
      label: `Steam · ★\u00a098 · 10 h. Very Positive. ${NOTE}`,
    });
  });

  it("leaves an Item without one as it was", () => {
    const preview = { rating: 98, ratingLabel: "Very Positive" };
    const facts = previewFacts(game(), preview);
    expect(facts).toBe("Steam · ★\u00a098");
    expect(factsNotes(game(), preview, facts)).toEqual({
      tooltip: "Very Positive",
      label: undefined,
    });
  });

  it("says a typed time is the user's", () => {
    const item = game({ completionTimes: times, manualCompletionTime: 30600 });
    expect(previewFacts(item, {})).toBe("Steam · 8½ h");
    expect(completionTimeNote(item)).toBe("Your time");
  });
});

describe("completionTimesText", () => {
  it("gives the times there are, and none without any", () => {
    expect(completionTimesText({ hastily: 320400, count: 1 })).toBe(
      "Time to complete, from 1 submission to IGDB: 89 h hastily",
    );
    expect(completionTimesText({})).toBeUndefined();
  });
});

describe("the hours of the Item editor", () => {
  it.each([
    ["8.5", 30600],
    ["8,5", 30600],
    [" 73 ", 262800],
    [".5", 1800],
    ["0", undefined],
    ["", undefined],
    ["-1", undefined],
    ["8h", undefined],
    ["1e3", undefined],
  ])("reads %j as %s seconds", (text, seconds) => {
    expect(parseHours(text)).toBe(seconds);
  });

  it("shows hours with at most two decimals", () => {
    expect([undefined, 30600, 262800, 37309].map(hoursText)).toEqual([
      "",
      "8.5",
      "73",
      "10.36",
    ]);
  });
});

it("the HowLongToBeat link searches for the title", () => {
  expect(howLongToBeatUrl("Baldur's Gate & more")).toBe(
    "https://howlongtobeat.com/?q=Baldur's%20Gate%20%26%20more",
  );
});
