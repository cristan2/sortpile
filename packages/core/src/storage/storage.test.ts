import { describe, expect, it } from "vitest";
import { MY_PILE_ID } from "../model/types.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState } from "../model/state.ts";
import { apply } from "../ops/apply.ts";
import { changesOf } from "./changes.ts";
import {
  currentSchema,
  migrate,
  NewerSchemaError,
  type Schema,
  type StoredData,
} from "./schema.ts";

const ctx: Context = { newId: sequentialIds(), now: () => 1 };

describe("changesOf", () => {
  it("names only the records and Settings fields the operation touched", () => {
    const board = apply(
      emptyState(),
      { kind: "createBoard", name: "Games" },
      ctx,
    );
    const boardId = board.createdIds[0]!;
    const list = apply(
      board.state,
      { kind: "addList", boardId, title: "Next" },
      ctx,
    );
    const listId = list.createdIds[0]!;

    expect(changesOf(board)).toEqual({
      boards: { [boardId]: board.state.boards[boardId] },
      settings: { boardOrder: [boardId], activeBoardId: boardId },
    });
    expect(changesOf(list)).toEqual({
      boards: { [boardId]: list.state.boards[boardId] },
      lists: { [listId]: list.state.lists[listId] },
    });
    // Undo: the removed List is `null`.
    expect(changesOf(apply(list.state, list.inverse, ctx))).toEqual({
      boards: { [boardId]: board.state.boards[boardId] },
      lists: { [listId]: null },
    });
  });
});

describe("migrate", () => {
  const mark = (from: number) => ({
    from,
    to: from + 1,
    migrate: (data: ReturnType<typeof emptyState>) => ({
      ...data,
      settings: {
        ...data.settings,
        boardOrder: [...data.settings.boardOrder, `from${from}`],
      },
    }),
  });
  const schema = { version: 3, migrations: [mark(1), mark(2)] } as Schema;

  it("runs the migrations from the data's version on, in order", () => {
    expect(migrate(emptyState(), 1, schema).settings).toMatchObject({
      boardOrder: ["from1", "from2"],
    });
    expect(migrate(emptyState(), 2, schema).settings).toMatchObject({
      boardOrder: ["from2"],
    });
  });

  it("drops metadataProvider from schema 1 Sources", () => {
    const data = {
      ...emptyState(),
      sources: {
        a: { id: "a", type: "film", metadataProvider: "tmdb" },
        b: { id: "b", type: "game" },
      },
    } as StoredData;
    expect(migrate(data, 1, currentSchema).sources).toEqual({
      a: { id: "a", type: "film", includePrices: false },
      b: { id: "b", type: "game", includePrices: false },
    });
  });

  it("adds an empty pileSorts to schema 2 Settings", () => {
    const old: Record<string, unknown> = { ...emptyState().settings };
    delete old["pileSorts"];
    const data = { ...emptyState(), settings: old } as StoredData;
    expect(migrate(data, 2, currentSchema).settings).toMatchObject({
      pileSorts: {},
    });
  });

  it("adds an empty pilesPanelOrder to schema 9 Settings", () => {
    const old: Record<string, unknown> = { ...emptyState().settings };
    delete old["pilesPanelOrder"];
    const data = { ...emptyState(), settings: old } as StoredData;
    expect(migrate(data, 9, currentSchema).settings).toMatchObject({
      pilesPanelOrder: [],
    });
  });

  it("adds an empty pileColors to schema 10 Settings", () => {
    const old: Record<string, unknown> = { ...emptyState().settings };
    delete old["pileColors"];
    const data = { ...emptyState(), settings: old } as StoredData;
    expect(migrate(data, 10, currentSchema).settings).toMatchObject({
      pileColors: {},
    });
  });

  it("adds an empty pileFilters to schema 11 Settings", () => {
    const old: Record<string, unknown> = { ...emptyState().settings };
    delete old["pileFilters"];
    const data = { ...emptyState(), settings: old } as StoredData;
    expect(migrate(data, 11, currentSchema).settings).toMatchObject({
      pileFilters: {},
    });
  });

  it("adds includePrices to schema 3 Sources, showPrices to Boards, and no Store country", () => {
    const data = {
      ...emptyState(),
      boards: { b: { id: "b", compact: true } },
      sources: {
        w: { id: "w", kind: "steam-wishlist" },
        l: { id: "l", kind: "steam-library" },
        f: { id: "f", kind: "letterboxd-zip" },
      },
    } as StoredData;
    const migrated = migrate(data, 3, currentSchema);
    expect(migrated.sources).toEqual({
      w: { id: "w", kind: "steam-wishlist", includePrices: true },
      l: { id: "l", kind: "steam-library", includePrices: false },
      f: { id: "f", kind: "letterboxd-zip", includePrices: false },
    });
    expect(migrated.boards).toEqual({
      b: { id: "b", compact: true, showPrices: true },
    });
    expect(migrated.settings).not.toHaveProperty("storeCountry");
  });

  it("gives schema 14 Items the Own pile that holds them, and adds no other Own pile", () => {
    const { piles, ...old } = emptyState();
    expect(piles).toEqual({});
    const data = {
      ...old,
      items: {
        mine: { id: "mine", inMyPile: true },
        sourced: { id: "sourced", inMyPile: false },
      },
    } as unknown as StoredData;
    const migrated = migrate(data, 14, currentSchema);
    expect(migrated.piles).toEqual({});
    expect(migrated.items).toEqual({
      mine: { id: "mine", ownPileId: MY_PILE_ID },
      sourced: { id: "sourced" },
    });
  });

  it("refuses newer data and a gap in the migrations", () => {
    expect(() => migrate(emptyState(), 4, schema)).toThrow(NewerSchemaError);
    expect(() => migrate(emptyState(), 0, schema)).toThrow("No migration");
  });
});

describe("the migration to version 5", () => {
  it("gives Settings empty typeMappings, and keeps existing ones", () => {
    const data = { ...emptyState(), settings: {} } as StoredData;
    expect(migrate(data, 4, currentSchema).settings).toMatchObject({
      typeMappings: {},
    });
    const kept = { ...emptyState(), settings: { typeMappings: { A: "game" } } };
    expect(
      migrate(kept as StoredData, 4, currentSchema).settings,
    ).toMatchObject({
      typeMappings: { A: "game" },
    });
  });
});

describe("the migration to version 6", () => {
  it("drops mergeDuplicates from Sources, and keeps the rest", () => {
    const data = {
      ...emptyState(),
      sources: {
        a: {
          id: "a",
          type: "game",
          mergeDuplicates: { enabled: true, preferSourceId: "a" },
        },
        b: { id: "b", type: "film" },
      },
    } as StoredData;
    expect(migrate(data, 5, currentSchema).sources).toEqual({
      a: { id: "a", type: "game" },
      b: { id: "b", type: "film" },
    });
  });
});

describe("the migration to version 7", () => {
  const item = (id: string, fields: object) => ({
    id,
    metadataMode: "target",
    type: "film",
    origins: [],
    targetUrl: "https://www.imdb.com/title/tt0113277/",
    ...fields,
  });

  it("gives bare hand-added film links their catalog entry's preview", () => {
    const data = {
      ...emptyState(),
      items: {
        a: item("a", {}),
        b: item("b", {
          type: undefined,
          targetUrl: "https://letterboxd.com/film/heat-1995/",
        }),
      },
    } as unknown as StoredData;
    const { items } = migrate(data, 6, currentSchema);
    expect(items).toMatchObject({
      a: { type: "film", metadataMode: "catalog" },
      b: { type: "film", metadataMode: "catalog" },
    });
  });

  it.each([
    ["a fetched preview", { preview: { title: "Heat" } }],
    ["a manual preview", { manualPreview: { title: "Heat" } }],
    ["a Source", { origins: [{ sourceId: "s", receivedIndex: 0 }] }],
    ["another Type", { type: "product" }],
    ["a custom Metadata URL", { metadataMode: "custom" }],
    ["another site's URL", { targetUrl: "https://example.com/heat" }],
  ])("leaves an Item with %s alone", (_, fields) => {
    const data = {
      ...emptyState(),
      items: { a: item("a", fields) },
    } as unknown as StoredData;
    expect(migrate(data, 6, currentSchema).items).toEqual(data.items);
  });
});

describe("the migration to version 8", () => {
  it("gives bare member review links their catalog entry's preview", () => {
    const review = (id: string, targetUrl: string) => ({
      id,
      metadataMode: "target",
      type: "film",
      origins: [],
      targetUrl,
    });
    const data = {
      ...emptyState(),
      items: {
        a: review("a", "https://letterboxd.com/cristan/film/the-post-2017/"),
        b: review("b", "https://letterboxd.com/cristan/film/the-post-2017/1/"),
        c: review("c", "https://letterboxd.com/cristan/watchlist/"),
      },
    } as unknown as StoredData;
    expect(migrate(data, 7, currentSchema).items).toMatchObject({
      a: { metadataMode: "catalog" },
      b: { metadataMode: "catalog" },
      c: { metadataMode: "target" },
    });
  });
});

describe("the migration to version 13", () => {
  it("gives bare Goodreads links their catalog entry's preview, and leaves other books alone", () => {
    const book = (id: string, fields: object) => ({
      id,
      metadataMode: "target",
      origins: [],
      targetUrl: "https://www.goodreads.com/book/show/104.Dune",
      ...fields,
    });
    const items = {
      a: book("a", {}),
      b: book("b", { type: "book" }),
      c: book("c", { type: "film" }),
      d: book("d", { type: "book", preview: { title: "Dune" } }),
      e: book("e", { type: "book", targetUrl: "https://example.com/dune" }),
      f: book("f", { manualPreview: { title: "Dune" } }),
      g: book("g", {
        metadataMode: "custom",
        customMetadataUrl: "https://example.com/dune",
      }),
      h: book("h", { origins: [{ sourceId: "s" }] }),
    };
    const data = { ...emptyState(), items } as unknown as StoredData;
    expect(migrate(data, 12, currentSchema).items).toEqual({
      ...items,
      a: { ...items.a, type: "book", metadataMode: "catalog" },
      b: { ...items.b, metadataMode: "catalog" },
    });
  });
});
