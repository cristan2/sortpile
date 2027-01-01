import { describe, expect, it } from "vitest";
import { sequentialIds } from "../model/ids.ts";
import { emptyState, type State } from "../model/state.ts";
import { openLibraryEntry } from "../api/catalog.ts";
import {
  MY_PILE_ID,
  type Item,
  type ItemCatalogQuery,
  type Source,
} from "../model/types.ts";
import { apply } from "../ops/apply.ts";
import type { Operation } from "../ops/operation.ts";
import {
  COLUMN_ID_SUFFIX,
  currentSchema,
  type Schema,
} from "../storage/schema.ts";
import { fromBackup, toBackup } from "./backup.ts";
import { BackupError } from "./errors.ts";

const ctx = { newId: sequentialIds(), now: () => 1 };

/** A State with a record of every kind, and every optional field of an Item and a Source. */
function fullState(): State {
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const board = run({ kind: "createBoard", name: "Games" })[0]!;
  const list = run({ kind: "addList", boardId: board, title: "Next" })[0]!;
  run({ kind: "setListColor", listId: list, color: "teal" });
  run({ kind: "setPileColor", pileId: MY_PILE_ID, color: "blue" });
  run({ kind: "setBoardColor", boardId: board, color: "#1a2b3c" });
  run({ kind: "setBoardSimple", boardId: board, simple: true });
  const [urlItem, , card] = run({
    kind: "addItemsFromLines",
    text: "https://example.com/a\nbuy milk",
    listId: list,
  });
  run({
    kind: "editCard",
    cardId: card!,
    titleOverride: "A",
    note: "n",
    color: "#1a2b3c",
  });
  run({
    kind: "editCard",
    cardId: card!,
    checked: true,
  });
  const item: Item = {
    ...state.items[urlItem!]!,
    type: "game",
    customMetadataUrl: "https://example.com/m",
    preview: {
      title: "T",
      site: "S",
      imageUrl: "https://example.com/i.png",
      rating: 5,
      releaseDate: "2020",
      runtime: 136,
      description: "d",
      price: {
        amount: 3599,
        currency: "EUR",
        originalAmount: 5999,
        fetchedAt: 1,
      },
      storeFacts: {
        platforms: ["windows", "linux"],
        deckCompatibility: "verified",
        vrOnly: false,
        vrSupported: true,
        hasDemo: true,
        earlyAccess: true,
        comingSoon: false,
        productKind: "game",
      },
      fetchedAt: 1,
    },
    manualPreview: { title: "M" },
    manualPrice: { amount: 1000, currency: "RON", fetchedAt: 1 },
    catalogEntry: { catalog: "igdb", id: "1", url: "https://example.com/c" },
    completionTimes: {
      hastily: 60,
      normally: 120,
      completely: 180,
      count: 3,
      gameId: "1",
      fetchedAt: 1,
    },
    manualCompletionTime: 90,
    catalogQuery: { title: "A", year: 2001 },
    rowTitle: { title: "A", authors: ["B"] },
    origins: [
      {
        sourceId: "s",
        receivedIndex: 0,
        sourceRank: 1,
        ownRating: 70,
        ownRatedAt: 1,
        liked: true,
        userTags: ["cinema"],
      },
    ],
    originalSourceId: "s",
  };
  const source: Source = {
    id: "s",
    createdAt: 1,
    updatedAt: 1,
    kind: "letterboxd-diary",
    name: "Letterboxd diary: filmfan_demo",
    config: {
      file: "watched.csv",
      diaryFile: "diary.csv",
      username: "filmfan_demo",
    },
    type: "mixed",
    useSharedMetadata: false,
    includePrices: false,
    autoRefresh: false,
    lastRefreshedAt: null,
    itemIds: [item.id],
  };
  return {
    ...state,
    settings: {
      ...state.settings,
      storeCountry: "RO",
      preferredCurrencies: ["RON", "EUR"],
    },
    items: { ...state.items, [item.id]: item },
    sources: { s: source },
  };
}

// The tests damage Backups in ways the types forbid.
/* eslint-disable @typescript-eslint/no-explicit-any */

/** The Backup of `fullState`, changed by hand. */
function edited(change: (file: any) => void): string {
  const file = JSON.parse(toBackup(fullState()));
  change(file);
  return JSON.stringify(file);
}

const first = (records: object): any => Object.values(records)[0];

describe("Backup", () => {
  it("round-trips all data", () => {
    const state = fullState();
    expect(fromBackup(toBackup(state))).toEqual(state);
    expect(fromBackup(toBackup(emptyState()))).toEqual(emptyState());
  });

  it("refuses a newer schemaVersion, saying so", () => {
    const text = edited(
      (file) => (file.schemaVersion = currentSchema.version + 1),
    );
    expect(() => fromBackup(text)).toThrow(/newer version of sortpile/);
  });

  it("restores a schema 1 Backup whose Source has a metadataProvider, without it", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    file.schemaVersion = 1;
    file.data.sources.s.metadataProvider = "tmdb";
    const restored = fromBackup(JSON.stringify(file));
    expect(restored.sources["s"]).not.toHaveProperty("metadataProvider");
    expect(restored).toEqual(state);
  });

  it("restores a schema 5 Backup whose Source has mergeDuplicates, without it", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    file.schemaVersion = 5;
    file.data.sources.s.mergeDuplicates = {
      enabled: true,
      preferSourceId: "s",
    };
    const restored = fromBackup(JSON.stringify(file));
    expect(restored.sources["s"]).not.toHaveProperty("mergeDuplicates");
    expect(restored).toEqual(state);
  });

  it.each([8, 2])(
    "restores a schema %i Backup, each List in a Column of its own, in order",
    (schemaVersion) => {
      const state = fullState();
      const board = Object.values(state.boards)[0]!;
      const file = JSON.parse(toBackup(state));
      file.schemaVersion = schemaVersion;
      const listIds = board.columns.flatMap((c) => c.listIds);
      delete file.data.boards[board.id].columns;
      file.data.boards[board.id].listIds = listIds;
      const restored = fromBackup(JSON.stringify(file));
      expect(restored.boards[board.id]).toEqual({
        ...board,
        columns: listIds.map((id) => ({
          id: `${id}${COLUMN_ID_SUFFIX}`,
          listIds: [id],
        })),
      });
      expect(restored.boards[board.id]).not.toHaveProperty("listIds");
    },
  );

  it("restores a Backup from before Pile sorts, with every Pile in Pile order", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    file.schemaVersion = 2;
    delete file.data.settings.pileSorts;
    expect(fromBackup(JSON.stringify(file)).settings.pileSorts).toEqual({});
  });

  it("keeps the Pile filters, and refuses an unknown field or choice, or an empty filter", () => {
    const state = fullState();
    const withFilters = (pileFilters: object) =>
      fromBackup(
        toBackup({
          ...state,
          settings: { ...state.settings, pileFilters },
        } as State),
      );
    const pileFilters = { s: { released: "exclude", hasDemo: "include" } };
    expect(withFilters(pileFilters).settings.pileFilters).toEqual(pileFilters);
    for (const filter of [{ size: "include" }, { hasDemo: "off" }, {}, null])
      expect(() => withFilters({ s: filter })).toThrow(BackupError);
  });

  it("keeps a Board's filter, and refuses an unknown field or choice, or an empty filter", () => {
    const state = fullState();
    const board = Object.values(state.boards)[0]!;
    const withFilter = (filter: unknown) =>
      fromBackup(
        toBackup({
          ...state,
          boards: { ...state.boards, [board.id]: { ...board, filter } },
        } as State),
      ).boards[board.id]!.filter;
    const filter = { released: "exclude", hasDemo: "include" };
    expect(withFilter(filter)).toEqual(filter);
    expect(withFilter(null)).toBeNull();
    for (const wrong of [{ size: "include" }, { hasDemo: "off" }, {}, "x"])
      expect(() => withFilter(wrong)).toThrow(BackupError);
  });

  it("restores a Backup from before prices with them set as §5.7 has it", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    file.schemaVersion = 3;
    file.data.sources.s.kind = "steam-wishlist";
    delete file.data.sources.s.includePrices;
    for (const board of Object.values<any>(file.data.boards))
      delete board.showPrices;
    delete file.data.settings.storeCountry;
    const restored = fromBackup(JSON.stringify(file));
    expect(restored.sources["s"]!.includePrices).toBe(true);
    expect(Object.values(restored.boards).map((b) => b.showPrices)).toEqual([
      true,
    ]);
    expect(restored.settings).not.toHaveProperty("storeCountry");
  });

  it("round-trips a GOG product id as catalogQuery, and refuses one that isn't digits", () => {
    const state = fullState();
    const id = Object.keys(state.items)[0]!;
    const withGog = {
      ...state,
      items: {
        ...state.items,
        [id]: { ...state.items[id]!, catalogQuery: { gogProductId: "1" } },
      },
    };
    expect(fromBackup(toBackup(withGog))).toEqual(withGog);
    const file = JSON.parse(toBackup(withGog));
    file.data.items[id].catalogQuery = { gogProductId: "limbo" };
    expect(() => fromBackup(JSON.stringify(file))).toThrow(/catalogQuery/);
  });

  it("keeps a book's ISBN and Goodreads id, its authors and its Open Library entry", () => {
    const state = fullState();
    const id = Object.keys(state.items)[0]!;
    const withBook = (catalogQuery: ItemCatalogQuery): State => ({
      ...state,
      items: {
        ...state.items,
        [id]: {
          ...state.items[id]!,
          catalogQuery,
          catalogEntry: openLibraryEntry("OL893414W"),
          preview: {
            title: "Dune",
            site: "Open Library",
            authors: ["Frank Herbert"],
            fetchedAt: 1,
          },
        },
      },
    });
    for (const query of [
      { isbn: "9780441013593" },
      { isbn: "9780441013593", goodreadsId: "104" },
      { goodreadsId: "104" },
    ]) {
      const book = withBook(query);
      expect(fromBackup(toBackup(book))).toEqual(book);
    }
    expect(() =>
      fromBackup(toBackup(withBook({ goodreadsId: "dune" }))),
    ).toThrow(/catalogQuery/);
  });

  it("keeps a film's runtime, 0 and none included, and refuses one that isn't a whole number of minutes", () => {
    const withRuntime = (runtime: unknown) => {
      const file = JSON.parse(toBackup(fullState()));
      const item = Object.values<any>(file.data.items).find((i) => i.preview);
      if (runtime === undefined) delete item.preview.runtime;
      else item.preview.runtime = runtime;
      return () =>
        fromBackup(JSON.stringify(file)).items[item.id]?.preview?.runtime;
    };
    for (const runtime of [136, 0, undefined])
      expect(withRuntime(runtime)()).toBe(runtime);
    for (const runtime of [-1, 90.5, "136"])
      expect(withRuntime(runtime)).toThrow(/runtime/);
  });

  it("restores a Backup whose previews have no store facts, or only some", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    const preview = Object.values<any>(file.data.items).find(
      (i) => i.preview,
    ).preview;
    preview.storeFacts = { productKind: "dlc" };
    expect(() => fromBackup(JSON.stringify(file))).not.toThrow();
    delete preview.storeFacts;
    const restored = fromBackup(JSON.stringify(file));
    expect(
      Object.values(restored.items).find((i) => i.preview)?.preview,
    ).not.toHaveProperty("storeFacts");
  });

  it.each([
    [
      "a Steam Deck compatibility in Steam's numbers",
      (f: any) =>
        (Object.values<any>(f.data.items).find(
          (i) => i.preview,
        ).preview.storeFacts.deckCompatibility = 3),
    ],
    [
      "a platform it doesn't know",
      (f: any) =>
        Object.values<any>(f.data.items)
          .find((i) => i.preview)
          .preview.storeFacts.platforms.push("amiga"),
    ],
    [
      "a Store country that isn't a two-letter code",
      (f: any) => (f.data.settings.storeCountry = "Romania"),
    ],
    [
      "a Preferred currency that isn't a currency",
      (f: any) => (f.data.settings.preferredCurrencies = ["RON", "XXX"]),
    ],
    [
      "a Preferred currency twice",
      (f: any) => (f.data.settings.preferredCurrencies = ["RON", "RON"]),
    ],
    [
      "Preferred currencies that aren't a list",
      (f: any) => (f.data.settings.preferredCurrencies = "RON"),
    ],
    [
      "a Manual price with no currency",
      (f: any) =>
        delete Object.values<any>(f.data.items).find((i) => i.manualPrice)
          .manualPrice.currency,
    ],
    [
      "a Manual price in major units",
      (f: any) =>
        (Object.values<any>(f.data.items).find(
          (i) => i.manualPrice,
        ).manualPrice.amount = 10.5),
    ],
    [
      "a Manual price whose currency isn't an ISO 4217 code",
      (f: any) =>
        (Object.values<any>(f.data.items).find(
          (i) => i.manualPrice,
        ).manualPrice.currency = "lei"),
    ],
    [
      "a Manual completion time that isn't whole seconds above zero",
      (f: any) =>
        (Object.values<any>(f.data.items).find(
          (i) => i.manualCompletionTime,
        ).manualCompletionTime = 0),
    ],
    [
      "fetched completion times that name no game",
      (f: any) =>
        delete Object.values<any>(f.data.items).find((i) => i.completionTimes)
          .completionTimes.gameId,
    ],
    [
      "a Card colour that is neither a preset nor #rrggbb",
      (f: any) => (first(f.data.cards).color = "wheat"),
    ],
    [
      "a List colour that is neither a preset nor #rrggbb",
      (f: any) => (first(f.data.lists).color = "wheat"),
    ],
    [
      "a Board colour that is neither a preset nor #rrggbb",
      (f: any) => (first(f.data.boards).color = "wheat"),
    ],
    [
      "a Card checked that isn't true",
      (f: any) => (first(f.data.cards).checked = false),
    ],
    [
      "a Board in Simple view that isn't true",
      (f: any) => (first(f.data.boards).simple = false),
    ],
    [
      "a Board locked that isn't true",
      (f: any) => (first(f.data.boards).locked = false),
    ],
    [
      "a Board without showPrices",
      (f: any) => delete first(f.data.boards).showPrices,
    ],
  ])("refuses %s", (_name, change) => {
    expect(() => fromBackup(edited(change))).toThrow(BackupError);
  });

  it("migrates an older Backup", () => {
    const old: Schema = { version: 1, migrations: [] };
    const schema: Schema = {
      version: 2,
      migrations: [
        {
          from: 1,
          to: 2,
          migrate: (data) => ({
            ...data,
            settings: { ...data.settings, theme: "dark" },
          }),
        },
      ],
    };
    const restored = fromBackup(toBackup(fullState(), old), schema);
    expect(restored.settings.theme).toBe("dark");
  });

  it("migrates a Backup that lacks a newer collection", () => {
    const schema: Schema = {
      version: 2,
      migrations: [
        { from: 1, to: 2, migrate: (data) => ({ ...data, sources: {} }) },
      ],
    };
    const text = edited((file) => {
      file.schemaVersion = 1;
      delete file.data.sources;
    });
    expect(fromBackup(text, schema).sources).toEqual({});
  });

  it("restores a Backup from before Own ratings, likes and a Source's User tags, its origins without them", () => {
    const state = fullState();
    const file = JSON.parse(toBackup(state));
    const origin = first(file.data.items).origins[0];
    delete origin.ownRating;
    delete origin.ownRatedAt;
    delete origin.liked;
    delete origin.userTags;
    expect(first(fromBackup(JSON.stringify(file)).items).origins).toEqual([
      { sourceId: "s", receivedIndex: 0, sourceRank: 1 },
    ]);
  });

  it("closes an open Pile that names no Source", () => {
    const open = (id: string) =>
      fromBackup(edited((f) => (f.data.settings.openPileId = id))).settings
        .openPileId;
    expect(open("gone")).toBeNull();
    expect(open("s")).toBe("s");
    expect(open("my-pile")).toBe("my-pile");
    expect(open("no-pile")).toBe("no-pile");
  });

  it.each([
    ["not JSON", "# Games"],
    ["another JSON file", `{"name":"x"}`],
    ["no data", `{"app":"sortpile","schemaVersion":1}`],
    ["no migration", edited((f) => (f.schemaVersion = 0))],
    ["a missing collection", edited((f) => delete f.data.cards)],
    ["a wrong field", edited((f) => (first(f.data.boards).compact = "yes"))],
    ["a wrong id", edited((f) => (first(f.data.lists).id = "other"))],
    [
      "a script URL",
      edited((f) => (first(f.data.items).targetUrl = "javascript:1")),
    ],
    ["a missing Item", edited((f) => (f.data.items = {}))],
    [
      "an Own rating off the half stars",
      edited((f) => (first(f.data.items).origins[0].ownRating = 75)),
    ],
    [
      "an Own rating of 0",
      edited((f) => (first(f.data.items).origins[0].ownRating = 0)),
    ],
    [
      "a Source's User tag that isn't text",
      edited((f) => (first(f.data.items).origins[0].userTags = [1])),
    ],
    [
      "a like of false",
      edited((f) => (first(f.data.items).origins[0].liked = false)),
    ],
    ["a stray List", edited((f) => (first(f.data.boards).columns = []))],
    [
      "an empty Column",
      edited((f) =>
        first(f.data.boards).columns.push({ id: "c", listIds: [] }),
      ),
    ],
    [
      "a List in two Columns",
      edited((f) => {
        const { columns } = first(f.data.boards);
        columns.push({ id: "c", listIds: [...columns[0].listIds] });
      }),
    ],
    [
      "two Columns with one id",
      edited((f) => {
        const board = first(f.data.boards);
        f.data.lists.l2 = { ...first(f.data.lists), id: "l2", cardIds: [] };
        board.columns.push({ id: board.columns[0].id, listIds: ["l2"] });
      }),
    ],
    [
      "a Column with an empty id",
      edited((f) => (first(f.data.boards).columns[0].id = "")),
    ],
    [
      "a Column that isn't an object",
      edited((f) => (first(f.data.boards).columns = ["x"])),
    ],
    ["a Board out of order", edited((f) => (f.data.settings.boardOrder = []))],
  ])("refuses %s", (_, text) => {
    expect(() => fromBackup(text)).toThrow(BackupError);
  });
});
