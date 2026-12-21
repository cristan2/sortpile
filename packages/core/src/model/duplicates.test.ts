import { describe, expect, it } from "vitest";
import { apply } from "../ops/apply.ts";
import type { Operation } from "../ops/operation.ts";
import type { SourceRow } from "../sources/rows.ts";
import { sequentialIds, type Context } from "./ids.ts";
import { duplicatesIndex, duplicateKeys } from "./duplicates.ts";
import { placedItemIds, placingCard } from "./placement.ts";
import { emptyState, type State } from "./state.ts";
import type { CatalogEntry, Id } from "./types.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

function run(state: State, op: Operation): { state: State; ids: Id[] } {
  const result = apply(state, op, ctx);
  return { state: result.state, ids: [...result.createdIds] };
}

const HADES_IGDB: CatalogEntry = {
  catalog: "igdb",
  id: "113112",
  url: "https://www.igdb.com/games/hades--1",
};
const STEAM_HADES = "https://store.steampowered.com/app/1145360/Hades/";
const GOG_HADES = "https://www.gog.com/en/game/hades";

/** A Source of the fake kind, filled with `rows`. */
function addSource(state: State, name: string, rows: SourceRow[]): State {
  return run(state, {
    kind: "addSource",
    source: { kind: "fake", name, config: {} },
    rows,
  }).state;
}

/** The id of the one Item whose Target URL or text is `content`, in the Pile of Source `name` or Everything else. */
function idOf(state: State, content: string, pile?: string): Id {
  const sourceId = Object.values(state.sources).find(
    (s) => s.name === pile,
  )?.id;
  const found = Object.values(state.items).filter(
    (item) =>
      (item.targetUrl === content || item.text === content) &&
      (sourceId === undefined
        ? item.inMyPile
        : item.origins.some((o) => o.sourceId === sourceId)),
  );
  expect(found).toHaveLength(1);
  return found[0]!.id;
}

describe("duplicateKeys", () => {
  it("has none for a Plain-text Item", () => {
    const { state } = run(emptyState(), {
      kind: "addItemsFromLines",
      text: "Hades",
    });
    expect(duplicateKeys(Object.values(state.items)[0]!)).toEqual([]);
  });
});

describe("duplicatesIndex", () => {
  it("finds Duplicates by catalog entry, across Piles", () => {
    let state = addSource(emptyState(), "Steam", [
      { targetUrl: STEAM_HADES, catalogEntry: HADES_IGDB },
    ]);
    state = addSource(state, "GOG", [
      { targetUrl: GOG_HADES, catalogEntry: HADES_IGDB },
      { targetUrl: "https://www.gog.com/en/game/celeste" },
    ]);
    const steam = idOf(state, STEAM_HADES, "Steam");
    const gog = idOf(state, GOG_HADES, "GOG");
    const index = duplicatesIndex(state.items);
    expect(index.duplicatesOf(steam)).toEqual([gog]);
    expect(index.duplicatesOf(gog)).toEqual([steam]);
    expect(index.hasDuplicates(steam)).toBe(true);
    const celeste = idOf(state, "https://www.gog.com/en/game/celeste", "GOG");
    expect(index.duplicatesOf(celeste)).toEqual([]);
    expect(index.hasDuplicates(celeste)).toBe(false);
    expect(index.withDuplicates(celeste)).toEqual([celeste]);
  });

  it("finds Duplicates by normalized Target URL, across Piles", () => {
    let state = addSource(emptyState(), "GOG", [{ targetUrl: GOG_HADES }]);
    state = run(state, {
      kind: "addItemsFromLines",
      // Another language, and a tracking parameter: the same normalized Target URL (§5.2).
      text: "https://gog.com/de/game/hades?utm_source=x",
    }).state;
    const gog = idOf(state, GOG_HADES, "GOG");
    const mine = idOf(state, "https://gog.com/de/game/hades?utm_source=x");
    expect(duplicatesIndex(state.items).duplicatesOf(mine)).toEqual([gog]);
  });

  it("finds Duplicates by Target URL within Everything else", () => {
    const { state } = run(emptyState(), {
      kind: "addItemsFromLines",
      text: `${STEAM_HADES}\nhttps://store.steampowered.com/app/1145360`,
    });
    const [a, b] = Object.keys(state.items);
    const index = duplicatesIndex(state.items);
    expect(index.duplicatesOf(a!)).toEqual([b]);
    expect(new Set(index.withDuplicates(b!))).toEqual(new Set([a, b]));
  });

  it("finds none for Plain-text Items, even with the same text", () => {
    let state = run(emptyState(), {
      kind: "addItemsFromLines",
      text: "Hades",
    }).state;
    state = run(state, { kind: "addItemsFromLines", text: "Hades" }).state;
    const index = duplicatesIndex(state.items);
    for (const id of Object.keys(state.items))
      expect(index.hasDuplicates(id)).toBe(false);
  });

  it("follows the relation through: a catalog entry and a Target URL join three Items", () => {
    let state = addSource(emptyState(), "Steam", [
      { targetUrl: STEAM_HADES, catalogEntry: HADES_IGDB },
    ]);
    state = addSource(state, "GOG", [
      { targetUrl: GOG_HADES, catalogEntry: HADES_IGDB },
    ]);
    // Added by hand, with no catalog entry yet: a Duplicate of the GOG copy by Target URL only.
    state = run(state, { kind: "addItemsFromLines", text: GOG_HADES }).state;
    const steam = idOf(state, STEAM_HADES, "Steam");
    const mine = idOf(state, GOG_HADES);
    expect(duplicatesIndex(state.items).duplicatesOf(steam)).toHaveLength(2);
    expect(duplicatesIndex(state.items).duplicatesOf(mine)).toContain(steam);
  });

  it("is kept per Items object, and built again when the Items change", () => {
    let state = addSource(emptyState(), "Steam", [{ targetUrl: STEAM_HADES }]);
    const index = duplicatesIndex(state.items);
    expect(duplicatesIndex({ ...state }.items)).toBe(index);
    state = run(state, { kind: "addItemsFromLines", text: STEAM_HADES }).state;
    const next = duplicatesIndex(state.items);
    expect(next).not.toBe(index);
    expect(next.hasDuplicates(idOf(state, STEAM_HADES))).toBe(true);
  });
});

describe("placement", () => {
  /** A Board with one List, a Steam and a GOG Pile each holding Hades, and Celeste in Everything else. */
  function setup() {
    let { state, ids } = run(emptyState(), { kind: "createBoard", name: "B" });
    const boardId = ids[0]!;
    ({ state, ids } = run(state, {
      kind: "addList",
      boardId,
      title: "L",
    }));
    const listId = ids[0]!;
    ({ state, ids } = run(state, { kind: "createBoard", name: "Other" }));
    const otherId = ids[0]!;
    state = addSource(state, "Steam", [
      { targetUrl: STEAM_HADES, catalogEntry: HADES_IGDB },
    ]);
    state = addSource(state, "GOG", [
      { targetUrl: GOG_HADES, catalogEntry: HADES_IGDB },
    ]);
    state = run(state, {
      kind: "addItemsFromLines",
      text: "https://store.steampowered.com/app/504230",
    }).state;
    return {
      state,
      boardId,
      listId,
      otherId,
      steam: idOf(state, STEAM_HADES, "Steam"),
      gog: idOf(state, GOG_HADES, "GOG"),
      celeste: idOf(state, "https://store.steampowered.com/app/504230"),
    };
  }

  it("Places an Item through its Duplicate's Card, on that Board only", () => {
    const s = setup();
    const { state, ids } = run(s.state, {
      kind: "placeItem",
      itemId: s.steam,
      listId: s.listId,
      index: 0,
    });
    const board = state.boards[s.boardId];
    expect(placedItemIds(state, board)).toEqual(new Set([s.steam, s.gog]));
    expect(placedItemIds(state, state.boards[s.otherId]).size).toBe(0);
    expect(placedItemIds(state, undefined).size).toBe(0);
    const card = state.cards[ids[0]!];
    expect(placingCard(state, board, s.gog)).toBe(card);
    expect(placingCard(state, board, s.steam)).toBe(card);
    expect(placingCard(state, board, s.celeste)).toBeUndefined();
    expect(placingCard(state, state.boards[s.otherId], s.gog)).toBeUndefined();
  });

  it("gives an Item's own Card before a Duplicate's", () => {
    const s = setup();
    const first = run(s.state, {
      kind: "placeItem",
      itemId: s.steam,
      listId: s.listId,
      index: 0,
    });
    const { state, ids } = run(first.state, {
      kind: "placeItem",
      itemId: s.gog,
      listId: s.listId,
      index: 1,
    });
    const board = state.boards[s.boardId];
    expect(placingCard(state, board, s.gog)).toBe(state.cards[ids[0]!]);
  });

  it("makes both Unplaced again when the Card is deleted", () => {
    const s = setup();
    const placed = run(s.state, {
      kind: "placeItem",
      itemId: s.gog,
      listId: s.listId,
      index: 0,
    });
    const { state } = run(placed.state, {
      kind: "deleteCard",
      cardId: placed.ids[0]!,
    });
    expect(placedItemIds(state, state.boards[s.boardId]).size).toBe(0);
    expect(
      placingCard(state, state.boards[s.boardId], s.steam),
    ).toBeUndefined();
  });
});
