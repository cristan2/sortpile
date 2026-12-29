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
  const state = sharedState(copy);
  return Object.values(state.cards).map((card) => ({
    card,
    item: state.items[card.itemId]!,
  }));
}

describe("sharedState", () => {
  it("holds all that the copy does: a copy of it is the same", () => {
    const copy: SharedCopy = {
      ...copyOf(full, { ...full, title: "Tunic" }),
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
    const state = sharedState(copy);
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
    const { items } = sharedState(copy);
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
    const { items } = sharedState(copy);
    expect(() => duplicatesIndex(items)).not.toThrow();
    const [only] = cardsOf(copy);
    expect(cardTitle(only!.card, only!.item)).toBe("https://");
  });
});
