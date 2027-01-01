import { describe, expect, it } from "vitest";
import { emptyState, type State } from "../model/state.ts";
import type { Board, Card, Item, List, Source } from "../model/types.ts";
import { omit } from "../ops/helpers.ts";
import {
  DEFAULT_SHARE_CHOICES,
  makeSharedCopy,
  SHARED_COPY_VERSION,
  type SharedCard,
} from "./copy.ts";
import { readSharedCopy, SharedCopyError } from "./read.ts";

const entity = (id: string) => ({ id, createdAt: 111222, updatedAt: 111222 });

/** An Item with every field that must never go along set, each to a value that can be searched for. */
const everything: Required<Omit<Item, "text">> = {
  ...entity("item-id"),
  targetUrl: "https://store.example/app/1",
  metadataMode: "target",
  customMetadataUrl: "https://secret.example/custom",
  type: "game",
  pageType: "SecretPageType",
  preview: {
    title: "Fetched title",
    site: "Example Store",
    authors: ["An Author"],
    imageUrl: "https://images.example/fetched.png",
    rating: 93,
    ratingLabel: "Very Positive",
    releaseDate: "2020-05-06",
    runtime: 136,
    description: "secret description",
    price: {
      amount: 987654,
      originalAmount: 987655,
      currency: "XTS",
      fetchedAt: 111222,
      country: "RO",
    },
    country: "RO",
    storeFacts: {
      platforms: ["windows", "linux"],
      deckCompatibility: "verified",
      vrOnly: false,
      vrSupported: true,
      hasDemo: true,
      earlyAccess: false,
      comingSoon: false,
      productKind: "game",
    },
    fetchedAt: 111222,
  },
  manualPreview: {
    title: "Typed title",
    imageUrl: "https://images.example/typed.png",
  },
  manualPrice: { amount: 987656, currency: "XTS", fetchedAt: 111222 },
  catalogEntry: { catalog: "igdb", id: "765", url: "https://igdb.example/s" },
  completionTimes: {
    hastily: 3600,
    normally: 7200,
    completely: 10800,
    count: 12,
    gameId: "765",
    fetchedAt: 111222,
  },
  manualCompletionTime: 987657,
  catalogQuery: { title: "Secret query", year: 1987 },
  rowTitle: { title: "Row title", authors: ["Row Author"] },
  providerTags: ["secret provider tag"],
  userTags: ["secret own tag"],
  origins: [
    {
      sourceId: "source-id",
      sourceRank: 987658,
      receivedIndex: 987659,
      addedToSourceAt: 111222,
      ownRating: 70,
      ownRatedAt: 111222,
      liked: true,
      userTags: ["secret source tag"],
    },
  ],
  originalSourceId: "source-id",
  ownPileId: "my-pile",
};

const plain = (id: string, text: string): Item => ({
  ...entity(id),
  text,
  metadataMode: "target",
  providerTags: [],
  userTags: [],
  origins: [],
  ownPileId: "my-pile",
});

const source: Source = {
  ...entity("source-id"),
  kind: "steam-wishlist",
  name: "Secret source",
  config: { profile: "secret-profile" },
  type: "game",
  useSharedMetadata: false,
  includePrices: true,
  autoRefresh: false,
  lastRefreshedAt: 111222,
  itemIds: ["item-id"],
};

function setup(): State {
  const board: Required<Board> = {
    ...entity("board-id"),
    name: "Games",
    columns: [
      { id: "column-1", listIds: ["list-1", "list-2"] },
      { id: "column-2", listIds: ["list-3"] },
    ],
    compact: false,
    simple: true,
    showPrices: true,
    locked: true,
    hiddenPileIds: ["source-id"],
    defaultPileId: "pile-id",
    color: "#123456",
    filter: { hasDemo: "include" },
    sort: null,
  };
  const list = (
    id: string,
    title: string,
    cardIds: string[],
    boardId = "board-id",
  ): List => ({
    ...entity(id),
    boardId,
    title,
    cardIds,
    filter: null,
    sort: null,
  });
  const card = (id: string, listId: string, itemId: string): Card => ({
    ...entity(id),
    listId,
    itemId,
  });
  return {
    ...emptyState(),
    boards: {
      "board-id": board,
      other: {
        ...board,
        id: "other",
        name: "Secret board",
        columns: [{ id: "column-3", listIds: ["list-4"] }],
      },
    },
    lists: {
      "list-1": {
        ...list("list-1", "Next", ["card-0", "card-1"]),
        color: "blue",
      },
      "list-2": list("list-2", "Empty", []),
      "list-3": list("list-3", "Later", ["card-2"]),
      "list-4": list("list-4", "Secret list", ["card-3"], "other"),
    },
    cards: {
      "card-0": card("card-0", "list-1", "hidden"),
      "card-1": {
        ...card("card-1", "list-1", "item-id"),
        titleOverride: "My title",
        note: "my note",
        color: "#123456",
        checked: true,
      },
      "card-2": card("card-2", "list-3", "hidden"),
      "card-3": {
        ...card("card-3", "list-4", "item-id"),
        note: "secret other note",
      },
    },
    items: {
      "item-id": everything,
      hidden: plain("hidden", "Hidden by the filter"),
    },
    sources: { "source-id": source },
  };
}

const fullCard: SharedCard = {
  targetUrl: "https://store.example/app/1",
  titleOverride: "My title",
  color: "#123456",
  note: "my note",
  checked: true,
  type: "game",
  title: "Typed title",
  imageUrl: "https://images.example/typed.png",
  site: "Example Store",
  // A book's row names it over the fetched preview (§5.5.5), and so what the Card shows.
  authors: ["Row Author"],
  rating: 93,
  ratingLabel: "Very Positive",
  releaseDate: "2020-05-06",
  runtime: 136,
  storeFacts: everything.preview.storeFacts!,
  completionTimes: {
    hastily: 3600,
    normally: 7200,
    completely: 10800,
    count: 12,
  },
};
const all = { hiddenCards: true, notes: true, checked: true };
const throughJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value));

describe("makeSharedCopy", () => {
  it("holds the Board as it shows, and nothing else", () => {
    // `toStrictEqual`, so that any other field fails the test.
    expect(makeSharedCopy(setup(), "board-id", all)).toStrictEqual({
      version: SHARED_COPY_VERSION,
      name: "Games",
      compact: false,
      simple: true,
      columns: [
        {
          lists: [
            {
              title: "Next",
              color: "blue",
              cards: [{ text: "Hidden by the filter" }, fullCard],
            },
            { title: "Empty", cards: [] },
          ],
        },
        {
          lists: [
            { title: "Later", cards: [{ text: "Hidden by the filter" }] },
          ],
        },
      ],
    });
  });

  it("leaves out a runtime of 0, which says TMDB has none", () => {
    const state = setup();
    const item = state.items["item-id"]!;
    const unknown = { ...item, preview: { ...item.preview!, runtime: 0 } };
    const copy = makeSharedCopy(
      { ...state, items: { ...state.items, "item-id": unknown } },
      "board-id",
      all,
    );
    expect(JSON.stringify(copy)).not.toContain("runtime");
  });

  it("never holds what §13.1.4 names", () => {
    const json = JSON.stringify(makeSharedCopy(setup(), "board-id", all));
    // A Price, a time typed by hand, ranks, dates and ids by their values; the rest by the word they all have.
    for (const never of [
      /secret/i,
      /98765\d/,
      /XTS/,
      /"RO"/,
      /111222/,
      /-id"/,
      /igdb/,
      /Fetched title|fetched\.png/,
      /[oO]wnRat|liked|[tT]ags|[pP]rice|70/,
    ])
      expect(json).not.toMatch(never);
  });

  it("leaves out the Cards the Board's filter hides, notes, and Checked, as chosen", () => {
    const state = setup();
    const byDefault = makeSharedCopy(state, "board-id", DEFAULT_SHARE_CHOICES);
    expect(JSON.stringify(byDefault)).not.toContain("Hidden by the filter");
    expect(byDefault.columns[0]!.lists[0]!.cards).toStrictEqual([
      omit(fullCard, "note"),
    ]);
    expect(byDefault.columns[1]!.lists[0]!.cards).toEqual([]);

    const unchecked = makeSharedCopy(state, "board-id", {
      ...all,
      checked: false,
    });
    expect(JSON.stringify(unchecked)).not.toContain("checked");
  });

  it("gives the fetched completion time only when a Card shows it, and only web addresses as pictures", () => {
    const state = setup();
    const times = omit(everything.completionTimes, "normally");
    const cardOf = (item: Item) =>
      makeSharedCopy(
        { ...state, items: { ...state.items, "item-id": item } },
        "board-id",
        DEFAULT_SHARE_CHOICES,
      ).columns[0]!.lists[0]!.cards[0]!;
    expect(
      cardOf({ ...everything, completionTimes: times }),
    ).not.toHaveProperty("completionTimes");
    expect(
      cardOf({
        ...everything,
        manualPreview: { title: "T", imageUrl: "C:\\pictures\\me.png" },
      }),
    ).not.toHaveProperty("imageUrl");
  });
});

describe("readSharedCopy", () => {
  const copy = makeSharedCopy(setup(), "board-id", all);
  /** A copy whose only Card is this one. */
  const withCard = (card: unknown) => ({
    ...copy,
    columns: [{ lists: [{ title: "L", cards: [card] }] }],
  });
  const readCard = (card: unknown) =>
    readSharedCopy(throughJson(withCard(card))).columns[0]!.lists[0]!.cards[0];

  it("gives back what was copied", () => {
    expect(readSharedCopy(throughJson(copy))).toStrictEqual(copy);
  });

  it.each([
    ["not an object", "copy"],
    ["null", null],
    ["another version", { ...copy, version: SHARED_COPY_VERSION + 1 }],
    ["no version", { ...copy, version: undefined }],
    ["a name that isn't text", { ...copy, name: { a: 1 } }],
    ["an empty Column", { ...copy, columns: [{ lists: [] }] }],
    ["Columns that aren't a list", { ...copy, columns: { length: 1 } }],
    ["a Card with neither text nor URL", withCard({ title: "x" })],
    [
      "a Card with both",
      withCard({ text: "x", targetUrl: "https://a.example" }),
    ],
    ["a colour that is CSS", withCard({ text: "x", color: "red;x:url(y)" })],
    ["an unknown Type", withCard({ text: "x", type: "song" })],
    ["a rating that is text", withCard({ text: "x", rating: "93" })],
    ["a rating over 100", withCard({ text: "x", rating: 1e308 })],
    [
      "a count below zero",
      withCard({ text: "x", completionTimes: { normally: 1, count: -5 } }),
    ],
    ["a runtime below zero", withCard({ text: "x", runtime: -1 })],
    ["a wrong store fact", withCard({ text: "x", storeFacts: { vrOnly: 1 } })],
    [
      "a completion time below zero",
      withCard({ text: "x", completionTimes: { normally: -1 } }),
    ],
    ["a null field", withCard({ text: "x", note: null })],
  ])("refuses %s", (_name, data) => {
    expect(() => readSharedCopy(throughJson(data))).toThrow(SharedCopyError);
  });

  it("drops the addresses that aren't http or https", () => {
    expect(
      readCard({ text: "x", imageUrl: "data:image/svg+xml,<svg/>" }),
    ).toStrictEqual({ text: "x" });
    // It still shows, as text that links to nothing.
    expect(
      readCard({ targetUrl: "javascript:alert(1)", title: "Click" }),
    ).toStrictEqual({ text: "javascript:alert(1)", title: "Click" });
  });

  it("leaves out fields the format doesn't have", () => {
    const card = JSON.parse('{"text":"x","__proto__":{"note":"n"},"price":5}');
    const read = readCard(card)!;
    expect(read).toStrictEqual({ text: "x" });
    expect(read.note).toBeUndefined();
  });
});
