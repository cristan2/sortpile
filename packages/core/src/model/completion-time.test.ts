import { describe, expect, it } from "vitest";
import {
  COMPLETION_TIMES_MAX_AGE_MS,
  fetchedCompletionTimes,
  formatCompletionTime,
  isCompletionTime,
  neededCompletionTimes,
  shownCompletionTime,
} from "./completion-time.ts";
import type { CatalogEntry, FetchedCompletionTimes, Item } from "./types.ts";

const HOUR = 3600;
const PORTAL_2: CatalogEntry = {
  catalog: "igdb",
  id: "72",
  url: "https://www.igdb.com/games/portal-2",
};
const times: FetchedCompletionTimes = {
  hastily: 16650,
  normally: 37309,
  completely: 97500,
  count: 37,
  gameId: "72",
  fetchedAt: 1000,
};
const game = (fields: Partial<Item> = {}) =>
  ({ type: "game", catalogEntry: PORTAL_2, ...fields }) as Item;

describe("shownCompletionTime (§5.8)", () => {
  it("shows the typed time, then `normally`, then none", () => {
    expect(
      shownCompletionTime(
        game({ completionTimes: times, manualCompletionTime: HOUR }),
      ),
    ).toEqual({ seconds: HOUR, manual: true });
    expect(shownCompletionTime(game({ completionTimes: times }))).toEqual({
      seconds: 37309,
      manual: false,
    });
    expect(shownCompletionTime(game())).toBeUndefined();
  });

  it("never falls back to `hastily` or `completely`", () => {
    const { normally: _, ...others } = times;
    void _;
    expect(
      shownCompletionTime(game({ completionTimes: others })),
    ).toBeUndefined();
  });

  it("ignores times of another entry, and of an Item that isn't a game", () => {
    const other = { ...times, gameId: "73" };
    expect(fetchedCompletionTimes(game({ completionTimes: other }))).toBe(
      undefined,
    );
    expect(
      shownCompletionTime(game({ completionTimes: times, type: "other" })),
    ).toBeUndefined();
  });
});

describe("neededCompletionTimes (§5.8)", () => {
  const fetchedAt = times.fetchedAt;

  it("asks for a game with no times, old ones, or another entry's", () => {
    expect(neededCompletionTimes(game(), fetchedAt)).toBe("72");
    const at = game({ completionTimes: times });
    expect(neededCompletionTimes(at, fetchedAt)).toBeUndefined();
    const oldest = fetchedAt + COMPLETION_TIMES_MAX_AGE_MS;
    expect(neededCompletionTimes(at, oldest)).toBeUndefined();
    expect(neededCompletionTimes(at, oldest + 1)).toBe("72");
    const moved = game({
      completionTimes: times,
      catalogEntry: { ...PORTAL_2, id: "73" },
    });
    expect(neededCompletionTimes(moved, fetchedAt)).toBe("73");
  });

  it("doesn't ask again about a game without times until that answer is old", () => {
    const none = game({ completionTimes: { gameId: "72", fetchedAt } });
    expect(shownCompletionTime(none)).toBeUndefined();
    expect(neededCompletionTimes(none, fetchedAt + 1)).toBeUndefined();
  });

  it("asks nothing for a film, an Item without an entry, or an id that isn't IGDB's", () => {
    const film = {
      type: "film",
      catalogEntry: { ...PORTAL_2, catalog: "tmdb" },
    };
    expect(neededCompletionTimes(film as Item, 0)).toBeUndefined();
    expect(neededCompletionTimes({ type: "game" } as Item, 0)).toBeUndefined();
    const odd = game({ catalogEntry: { ...PORTAL_2, id: "72) | id != (0" } });
    expect(neededCompletionTimes(odd, 0)).toBeUndefined();
  });
});

describe("formatCompletionTime (§5.8)", () => {
  it.each([
    [1, "1 min"],
    [45 * 60, "45 min"],
    [59 * 60 + 29, "59 min"],
    [59 * 60 + 30, "1 h"],
    [HOUR, "1 h"],
    [1.25 * HOUR, "1½ h"],
    [8.6 * HOUR, "8½ h"],
    [9.74 * HOUR, "9½ h"],
    [9.9 * HOUR, "10 h"],
    [10.4 * HOUR, "10 h"],
    [10.5 * HOUR, "11 h"],
    [73 * HOUR, "73 h"],
    [5225 * HOUR, "5225 h"],
  ])("writes %d s as %s", (seconds, text) => {
    expect(formatCompletionTime(seconds)).toBe(text);
  });
});

it("a completion time is a whole number of seconds above zero", () => {
  expect([1, 0, -1, 1.5, NaN, Infinity, "1"].map(isCompletionTime)).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
});
