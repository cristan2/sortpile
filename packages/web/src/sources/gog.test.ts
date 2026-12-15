import { normalizeUrl, type GogGame } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { PartialFetchError } from "./adapter.ts";
import {
  createGogLibraryAdapter,
  createGogWishlistAdapter,
  GOG_USER_KEY,
  gogRows,
} from "./gog.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A fake sortpile server that answers every request with `response` and records the URLs. */
function fakeServer(response: () => Response) {
  const urls: string[] = [];
  const fetchFn: typeof fetch = (input) => {
    urls.push(String(input));
    return Promise.resolve(response());
  };
  return { fetch: fetchFn, urls };
}

const COVER = "https://images.gog-statics.com/limbo.png";

/** Games as the server gives them, from G1's recorded library: two share a pack's page. */
const GAMES: GogGame[] = [
  { productId: "1724299977", slug: "limbo", title: "LIMBO", imageUrl: COVER },
  {
    productId: "1207661313",
    slug: "quest_for_glory",
    title: "Quest for Glory (includes VGA Remake)",
  },
  {
    productId: "1207661323",
    slug: "quest_for_glory",
    title: "Quest for Glory 2",
  },
];

describe("gogRows", () => {
  it("gives a game its store page, with its row as the fallback preview and its product id as the query", () => {
    expect(gogRows(GAMES)[0]).toEqual({
      targetUrl: "https://www.gog.com/en/game/limbo",
      fallbackPreview: { title: "LIMBO", site: "GOG.com", imageUrl: COVER },
      catalogQuery: { gogProductId: "1724299977" },
    });
  });

  it("keys the games of a shared pack page by product id, with the row's preview", () => {
    const rows = gogRows(GAMES);
    expect(rows[1]).toEqual({
      targetUrl:
        "https://www.gog.com/en/game/quest_for_glory#product=1207661313",
      preview: {
        title: "Quest for Glory (includes VGA Remake)",
        site: "GOG.com",
      },
      catalogQuery: { gogProductId: "1207661313" },
    });
    expect(rows.map((row) => normalizeUrl(row.targetUrl ?? ""))).toEqual([
      "gog:slug:limbo",
      "gog:product:1207661313",
      "gog:product:1207661323",
    ]);
  });

  it("keeps delivery order, with no rank", () => {
    expect(gogRows(GAMES).every((row) => row.rank === undefined)).toBe(true);
  });
});

describe("the GOG adapters", () => {
  it("deliver games, and resolve a profile URL to its name", async () => {
    const adapter = createGogLibraryAdapter();
    expect(adapter.kind).toBe("gog-library");
    expect(adapter.itemType).toBe("game");
    expect(
      await adapter.resolve?.({
        [GOG_USER_KEY]: " https://www.gog.com/u/gog-test-user/games ",
      }),
    ).toEqual({
      config: { [GOG_USER_KEY]: "gog-test-user" },
      name: "GOG library: gog-test-user",
    });
    expect(
      createGogWishlistAdapter().defaultName({ [GOG_USER_KEY]: "a b" }),
    ).toBe("GOG wishlist");
  });

  it("refuse a profile that isn't one before asking the server", async () => {
    const server = fakeServer(() => json({ items: [] }));
    const adapter = createGogWishlistAdapter(server.fetch);
    await expect(adapter.resolve?.({ [GOG_USER_KEY]: "a/b" })).rejects.toThrow(
      /isn't a GOG profile/,
    );
    await expect(adapter.resolve?.({ [GOG_USER_KEY]: "" })).rejects.toThrow(
      /Enter a GOG profile/,
    );
    expect(server.urls).toEqual([]);
  });

  it("fetch the library as rows", async () => {
    const server = fakeServer(() => json({ items: GAMES }));
    const rows = await createGogLibraryAdapter(server.fetch).fetch({
      [GOG_USER_KEY]: "gog-test-user",
    });
    expect(rows).toHaveLength(3);
    expect(server.urls).toEqual(["/api/gog/library?user=gog-test-user"]);
  });

  it("fail with the server's message, such as an unknown profile's", async () => {
    const server = fakeServer(() =>
      json({ error: 'GOG has no public profile called "nobody".' }, 404),
    );
    await expect(
      createGogLibraryAdapter(server.fetch).fetch({ [GOG_USER_KEY]: "nobody" }),
    ).rejects.toThrow(/no public profile/);
  });

  it("give a wishlist's first page alone as a partial fetch that says how many GOG holds", async () => {
    const server = fakeServer(() =>
      json({ items: GAMES.slice(0, 1), total: 156 }),
    );
    const error = await createGogWishlistAdapter(server.fetch)
      .fetch({ [GOG_USER_KEY]: "gog-test-user" })
      .then(
        () => undefined,
        (e: unknown) => e,
      );
    expect(error).toBeInstanceOf(PartialFetchError);
    expect((error as PartialFetchError).message).toBe(
      "GOG returned only 1 of 156 games on this wishlist. Refresh to try again.",
    );
    expect((error as PartialFetchError).rows).toHaveLength(1);
    expect(server.urls).toEqual(["/api/gog/wishlist?user=gog-test-user"]);
  });
});
