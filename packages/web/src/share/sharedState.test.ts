import {
  cardTitle,
  duplicatesIndex,
  makeSharedCopy,
  readSharedCopy,
  SHARED_COPY_VERSION,
  type SharedCard,
  type SharedCopy,
} from "@sortpile/core";
import { describe, expect, it } from "vitest";
import {
  bareUnreadableSite,
  noPreviewReason,
  previewFacts,
} from "../previews/face.svelte.ts";
import { sharedState } from "./sharedState.ts";

const OWN_HOST = "sortpile.example";

const copyOf = (...cards: SharedCard[]): SharedCopy => ({
  version: SHARED_COPY_VERSION,
  name: "Games",
  compact: true,
  columns: [{ lists: [{ title: "Next", color: "red", cards }] }],
});

const full: Required<Omit<SharedCard, "text">> & { text?: never } = {
  targetUrl: "https://store.example/app/1",
  titleOverride: "My title",
  color: "#102030",
  note: "after the sale",
  checked: true,
  type: "game",
  title: "Hades",
  imageUrl: "https://images.example/hades.png",
  site: "Example Store",
  authors: ["An Author"],
  rating: 93,
  ratingLabel: "Very Positive",
  releaseDate: "2020-09-17",
  runtime: 136,
  storeFacts: { platforms: ["windows"], hasDemo: true, vrOnly: false },
  completionTimes: {
    hastily: 3600,
    normally: 72000,
    completely: 90000,
    count: 12,
  },
};

/** The Cards of a copy as the State has them, each with its Item. */
function cardsOf(copy: SharedCopy) {
  const state = sharedState(copy, OWN_HOST);
  return Object.values(state.cards).map((card) => ({
    card,
    item: state.items[card.itemId]!,
  }));
}

describe("sharedState", () => {
  it("holds all that the copy does: a copy of it is the same", () => {
    const copy: SharedCopy = {
      ...copyOf(full, { ...full, title: "Tunic" }),
      compact: false,
      simple: true,
      columns: [
        ...copyOf(full, { ...full, title: "Tunic" }).columns,
        {
          lists: [
            { title: "A", cards: [] },
            { title: "B", cards: [full] },
          ],
        },
      ],
    };
    const state = sharedState(copy, OWN_HOST);
    const choices = { hiddenCards: true, notes: true, checked: true };
    expect(makeSharedCopy(state, "board", choices)).toEqual(copy);
    expect(state.settings.activeBoardId).toBe("board");
    expect(state.boards["board"]).toMatchObject({
      locked: true,
      showPrices: false,
      filter: null,
    });
  });

  it("shows the facts of a Card, its completion time too, and makes no two Cards Duplicates by it", () => {
    const copy = copyOf(full, {
      ...full,
      targetUrl: "https://store.example/app/2",
    });
    const [first] = cardsOf(copy);
    expect(previewFacts(first!.item, first!.item.preview!)).toBe(
      "Example Store · An Author · ★\u00a093 · 20 h",
    );
    const { items } = sharedState(copy, OWN_HOST);
    const index = duplicatesIndex(items);
    for (const id of Object.keys(items))
      expect(index.duplicatesOf(id)).toEqual([]);
  });

  it("names a Card with no title by its text or address, and gives no advice on previews", () => {
    const cards = cardsOf(
      copyOf(
        { text: "buy a controller" },
        { targetUrl: "https://letterboxd.com/film/nope/" },
        { targetUrl: "https://www.imdb.com/title/tt0000001/", title: " " },
      ),
    );
    expect(cards.map(({ card, item }) => cardTitle(card, item))).toEqual([
      "buy a controller",
      "letterboxd.com/film/nope",
      "www.imdb.com/title/tt0000001",
    ]);
    for (const { item } of cards) {
      expect(noPreviewReason(item, { previewErrors: new Map() })).toBe(
        undefined,
      );
      expect(bareUnreadableSite(item)).toBe(undefined);
    }
  });

  it("takes an address that isn't one, as anyone can make a copy", () => {
    const copy = readSharedCopy(
      copyOf({ targetUrl: "https://", imageUrl: "http://[" }),
    );
    const { items } = sharedState(copy, OWN_HOST);
    expect(() => duplicatesIndex(items)).not.toThrow();
    const [only] = cardsOf(copy);
    expect(cardTitle(only!.card, only!.item)).toBe("https://");
  });

  it("leaves out a picture on the page's own host, which would get the viewer's cookies", () => {
    const pictures = [
      "https://sortpile.example/auth/steam",
      "HTTP://SORTPILE.example:8080/api/session",
      "https://user@sortpile.example/",
      "https://images.example/sortpile.example.png",
    ];
    const cards = cardsOf(
      copyOf(...pictures.map((imageUrl) => ({ text: "A", imageUrl }))),
    );
    expect(cards.map(({ item }) => item.preview?.imageUrl)).toEqual([
      undefined,
      undefined,
      undefined,
      pictures[3],
    ]);
  });

  it("takes an address made to be slow to read", () => {
    const long = 1_000_000;
    const copy = copyOf(
      { targetUrl: `https://a${"/".repeat(long)}x` },
      { targetUrl: `https://a/${"?".repeat(long)}\n` },
      { targetUrl: `https://a/b${"/".repeat(long)}` },
    );
    // Quadratic work on these takes minutes, past the test's time limit.
    const { items } = sharedState(copy, OWN_HOST);
    duplicatesIndex(items);
    expect(cardsOf(copy)[2]?.item.preview?.title).toBe("a/b");
  });
});
