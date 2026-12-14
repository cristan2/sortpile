import { afterEach, describe, expect, it } from "vitest";
import {
  fakeIgdb,
  IGDB_TEST_ENV,
  type FakeIgdb,
} from "../../../test/fake-igdb.ts";
import { createIgdbClient, NO_CREDENTIALS } from "./client.ts";
import { createIgdbProvider, NO_SUCH_GAME } from "./provider.ts";

const NOW = 1_765_000_000_000;
const fakes: FakeIgdb[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0))
    expect(fake.unanswered, "requests without a fixture").toEqual([]);
});

function provider(env: Record<string, string> = IGDB_TEST_ENV) {
  const fake = fakeIgdb();
  fakes.push(fake);
  return {
    fake,
    provider: createIgdbProvider({
      client: createIgdbClient({ env, fetch: fake.fetch }),
      now: () => NOW,
    }),
  };
}

describe("createIgdbProvider", () => {
  it("handles igdb:game:<slug> keys only", () => {
    const { provider: igdb } = provider();
    expect(igdb.handles("igdb:game:portal-2")).toBe(true);
    expect(igdb.handles("igdb:game:")).toBe(false);
    expect(igdb.handles("steam:app:620")).toBe(false);
    expect(igdb.handles("url:igdb.com/games/portal-2")).toBe(false);
  });

  it("gives a game's title, cover, rating, release date, summary and genres", async () => {
    const { provider: igdb } = provider();
    const results = await igdb.fetchMany(["igdb:game:portal-2"]);
    expect(results.get("igdb:game:portal-2")).toEqual({
      title: "Portal 2",
      site: "IGDB",
      imageUrl:
        "https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg",
      rating: 92,
      releaseDate: "2011-04-18",
      description: expect.stringMatching(/^Sequel to the acclaimed Portal/),
      fetchedAt: NOW,
      providerTags: ["Platform", "Puzzle", "Adventure"],
    });
  });

  it("asks for a whole batch in one query, and leaves out what a game lacks", async () => {
    const { fake, provider: igdb } = provider();
    const results = await igdb.fetchMany([
      "igdb:game:portal-2",
      "igdb:game:hades",
      "igdb:game:wubble-bubbles",
      "igdb:game:no-such-game-for-sortpile",
    ]);
    expect(fake.queries).toHaveLength(1);
    // A rating with too few ratings behind it shows none.
    expect(results.get("igdb:game:hades")).not.toHaveProperty("rating");
    expect(results.get("igdb:game:hades")).toHaveProperty(
      "releaseDate",
      "1995-05-01",
    );
    expect(results.get("igdb:game:wubble-bubbles")).toEqual({
      title: "Wubble Bubbles",
      site: "IGDB",
      fetchedAt: NOW,
      providerTags: [],
    });
    expect(results.get("igdb:game:no-such-game-for-sortpile")).toEqual(
      new Error(NO_SUCH_GAME),
    );
  });

  it("answers every key with the client's error without the Twitch keys", async () => {
    const { fake, provider: igdb } = provider({});
    const results = await igdb.fetchMany(["igdb:game:portal-2"]);
    expect((results.get("igdb:game:portal-2") as Error).message).toBe(
      NO_CREDENTIALS,
    );
    expect(fake.sent).toEqual([]);
  });
});
