import { describe, expect, it } from "vitest";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState, type State } from "../model/state.ts";
import { allUserTags } from "../model/tags.ts";
import {
  MY_PILE_ID,
  type Id,
  type Item,
  type TitleYearQuery,
} from "../model/types.ts";
import {
  cardsOnlyFromSource,
  contentKey,
  itemsInOtherPiles,
  pileOrder,
  type SourceRow,
} from "../sources/rows.ts";
import { apply } from "./apply.ts";
import { NEVER_FETCHED } from "./sources.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { Operation } from "./operation.ts";

let clock = 1000;
const ctx: Context = { newId: sequentialIds("id"), now: () => ++clock };

/** Applies an operation, checking that its inverse restores the state exactly and that redo gives it again. */
function run(state: State, op: Operation) {
  const before = structuredClone(state);
  const result = apply(state, op, ctx);
  expect(state).toEqual(before);
  expectConsistent(result.state);
  const inverse = JSON.parse(JSON.stringify(result.inverse)) as Operation;
  const undone = apply(result.state, inverse, ctx);
  expect(undone.state).toEqual(state);
  expect(apply(undone.state, undone.inverse, ctx).state).toEqual(result.state);
  return result;
}

function expectConsistent(state: State): void {
  for (const source of Object.values(state.sources)) {
    for (const id of source.itemIds) {
      const item = state.items[id];
      expect(item).toBeDefined();
      expect(item!.origins.some((o) => o.sourceId === source.id)).toBe(true);
    }
  }
  for (const item of Object.values(state.items)) {
    expect(item.ownPileId !== undefined || item.origins.length > 0).toBe(true);
    for (const origin of item.origins)
      expect(state.sources[origin.sourceId]?.itemIds).toContain(item.id);
  }
  for (const card of Object.values(state.cards))
    expect(state.items[card.itemId]).toBeDefined();
  for (const list of Object.values(state.lists))
    for (const id of list.cardIds) expect(state.cards[id]).toBeDefined();
}

const urls = (...paths: string[]): SourceRow[] =>
  paths.map((path) => ({ targetUrl: `https://example.com/${path}` }));

/** A Board with one List, and a Source "S" delivering a, b, c. */
function fixture(rows: readonly SourceRow[] = urls("a", "b", "c")) {
  let state = emptyState();
  const step = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const [board] = step({ kind: "createBoard", name: "B" }) as [Id];
  const [list] = step({ kind: "addList", boardId: board, title: "L" }) as [Id];
  const [sourceId] = step({
    kind: "addSource",
    source: { kind: "fake", name: "S", config: {} },
    rows,
  }) as [Id];
  return { state: () => state, step, board, list, sourceId };
}

const pathOf = (item: Item) =>
  item.text ?? new URL(item.targetUrl).pathname.slice(1);
const pile = (state: State, sourceId: Id) =>
  state.sources[sourceId]!.itemIds.map((id) => pathOf(state.items[id]!));
const itemAt = (state: State, sourceId: Id, path: string) =>
  state.sources[sourceId]!.itemIds.map((id) => state.items[id]!).find(
    (item) => pathOf(item) === path,
  )!;
const myPile = (state: State) =>
  Object.values(state.items)
    .filter((item) => item.ownPileId === "my-pile")
    .map(pathOf);

describe("addSource", () => {
  it("creates the Source with its defaults and fills its Pile in delivery order", () => {
    const result = run(emptyState(), {
      kind: "addSource",
      source: { kind: "fake", name: "Mine", config: { rows: "x" } },
      rows: [{ text: "Hades" }, ...urls("a")],
    });
    const [sourceId, ...itemIds] = result.createdIds as [Id, ...Id[]];
    const source = result.state.sources[sourceId]!;
    expect(source).toMatchObject({
      kind: "fake",
      name: "Mine",
      config: { rows: "x" },
      type: "mixed",
      useSharedMetadata: false,
      autoRefresh: false,
      lastRefreshedAt: result.state.sources[sourceId]!.createdAt,
      itemIds,
    });
    expect(pile(result.state, sourceId)).toEqual(["Hades", "a"]);
    const item = result.state.items[itemIds[0]!]!;
    expect(item).toMatchObject({
      originalSourceId: sourceId,
      origins: [{ sourceId, receivedIndex: 0 }],
    });
    expect(item).not.toHaveProperty("ownPileId");
    expect(item.type).toBeUndefined();
  });

  it("gives new Items the Source's type unless it is mixed", () => {
    const result = run(emptyState(), {
      kind: "addSource",
      source: { kind: "fake", name: "Games", config: {}, type: "game" },
      rows: urls("a"),
    });
    expect(result.state.items[result.createdIds[1]!]!.type).toBe("game");
  });

  it("gives a mixed Source's new Items the Type their URL implies", () => {
    const result = run(emptyState(), {
      kind: "addSource",
      source: { kind: "fake", name: "Mixed", config: {} },
      rows: [
        { targetUrl: "https://store.steampowered.com/app/620/Portal_2/" },
        { targetUrl: "https://www.imdb.com/title/tt0816692/" },
        { targetUrl: "https://example.com/a" },
        { text: "Hades" },
      ],
    });
    const types = result.createdIds
      .slice(1)
      .map((id) => result.state.items[id]!.type);
    expect(types).toEqual(["game", "film", undefined, undefined]);
  });

  it("puts new Items in catalog mode when the Source uses shared metadata, except Plain-text Items", () => {
    const add = (useSharedMetadata: boolean) => {
      const result = run(emptyState(), {
        kind: "addSource",
        source: {
          kind: "fake",
          name: "Films",
          config: {},
          type: "film",
          useSharedMetadata,
        },
        rows: [...urls("a"), { text: "Hades" }],
      });
      return result.createdIds
        .slice(1)
        .map((id) => result.state.items[id]!.metadataMode);
    };
    expect(add(true)).toEqual(["catalog", "target"]);
    expect(add(false)).toEqual(["target", "target"]);
  });

  it("applies changed import options only to Items added later", () => {
    const { state, step, sourceId } = fixture();
    const before = state().sources[sourceId]!.itemIds;
    step({
      kind: "setSourceOptions",
      sourceId,
      options: { type: "film", useSharedMetadata: true },
    });
    for (const id of before)
      expect(state().items[id]!.metadataMode).toBe("target");
    step({
      kind: "refreshSource",
      sourceId,
      rows: urls(...before.map((id) => pathOf(state().items[id]!)), "new"),
    });
    const added = state()
      .sources[sourceId]!.itemIds.filter((id) => !before.includes(id))
      .map((id) => state().items[id]!);
    expect(added.map((item) => [item.type, item.metadataMode])).toEqual([
      ["film", "catalog"],
    ]);
    for (const id of before)
      expect(state().items[id]!.metadataMode).toBe("target");
  });

  it("refuses a row with neither a text nor an http(s) URL, and a name that is too long", () => {
    const add =
      (rows: SourceRow[], name = "S") =>
      () =>
        apply(
          emptyState(),
          {
            kind: "addSource",
            source: { kind: "fake", name, config: {} },
            rows,
          },
          ctx,
        );
    expect(add([{ targetUrl: "ftp://x" }])).toThrow(OperationError);
    expect(add([{} as SourceRow])).toThrow(OperationError);
    expect(add([], "x".repeat(201))).toThrow(OperationError);
  });

  it("keeps the first of rows with the same identity", () => {
    const { state, sourceId } = fixture([
      { targetUrl: "https://www.example.com/a/?utm_source=x" },
      { targetUrl: "https://example.com/a" },
      { text: "a" },
    ]);
    expect(state().sources[sourceId]!.itemIds).toHaveLength(2);
  });
});

describe("refreshSource", () => {
  it("adds new Items, keeps those still delivered and deletes gone ones without Cards", () => {
    const { state, sourceId } = fixture();
    const kept = itemAt(state(), sourceId, "b");
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: urls("b", "d"),
    });
    expect(pile(result.state, sourceId)).toEqual(["b", "d"]);
    expect(result.state.items[kept.id]).toMatchObject({
      createdAt: kept.createdAt,
      origins: [{ sourceId, receivedIndex: 0 }],
    });
    expect(Object.keys(result.state.items)).toHaveLength(2);
    expect(result.createdIds).toHaveLength(1);
    expect(result.state.sources[sourceId]!.lastRefreshedAt).toBeGreaterThan(
      state().sources[sourceId]!.lastRefreshedAt!,
    );
  });

  it("matches Items by normalized Target URL and by text", () => {
    const { state, sourceId } = fixture([
      { targetUrl: "https://store.steampowered.com/app/620/Portal_2/" },
      { text: "Hades" },
    ]);
    const before = state().sources[sourceId]!.itemIds;
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [
        { text: "Hades" },
        { targetUrl: "https://store.steampowered.com/app/620" },
      ],
    });
    expect([...result.state.sources[sourceId]!.itemIds].sort()).toEqual(
      [...before].sort(),
    );
    // The Item keeps the URL it was first delivered with.
    expect(
      result.state.items[before[0]!]!.targetUrl?.endsWith("Portal_2/"),
    ).toBe(true);
  });

  it("turns a gone Item with a Card into an Orphan in My pile that keeps its Cards", () => {
    const { state, step, list, sourceId } = fixture();
    const a = itemAt(state(), sourceId, "a");
    step({ kind: "placeItem", itemId: a.id, listId: list, index: 0 });
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: urls("b", "c"),
    });
    expect(result.state.items[a.id]).toMatchObject({
      ownPileId: "my-pile",
      origins: [],
      originalSourceId: sourceId,
    });
    expect(myPile(result.state)).toEqual(["a"]);
    expect(result.state.lists[list]!.cardIds).toHaveLength(1);
    expect(pile(result.state, sourceId)).toEqual(["b", "c"]);
  });

  it("re-adopts its Orphan when it delivers the Item again, Cards and all", () => {
    const { state, step, list, sourceId } = fixture();
    const a = itemAt(state(), sourceId, "a");
    step({ kind: "placeItem", itemId: a.id, listId: list, index: 0 });
    step({ kind: "refreshSource", sourceId, rows: urls("b") });
    expect(myPile(state())).toEqual(["a"]);
    const cards = state().lists[list]!.cardIds;
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [
        { targetUrl: "https://example.com/b", rank: 2 },
        {
          targetUrl: "https://www.example.com/a/",
          rank: 1,
          addedToSourceAt: 7,
        },
      ],
    });
    expect(result.createdIds).toEqual([]);
    expect(pile(result.state, sourceId)).toEqual(["a", "b"]);
    expect(result.state.items[a.id]).toMatchObject({
      originalSourceId: sourceId,
      origins: [
        { sourceId, sourceRank: 1, receivedIndex: 1, addedToSourceAt: 7 },
      ],
      targetUrl: "https://example.com/a",
    });
    expect(myPile(result.state)).toEqual([]);
    expect(result.state.lists[list]!.cardIds).toEqual(cards);
    expect(Object.keys(result.state.items)).toHaveLength(2);
  });

  it("doesn't re-adopt another Source's Orphan, nor an Item added by hand", () => {
    const { state, step, list, sourceId } = fixture();
    const [other] = step({
      kind: "addSource",
      source: { kind: "fake", name: "T", config: {} },
      rows: urls("x"),
    }) as [Id];
    const x = itemAt(state(), other, "x");
    step({ kind: "placeItem", itemId: x.id, listId: list, index: 0 });
    step({ kind: "refreshSource", sourceId: other, rows: [] });
    step({ kind: "addItemsFromLines", text: "Hades" });
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [...urls("a", "x"), { text: "Hades" }],
    });
    expect(result.createdIds).toHaveLength(2);
    expect(result.state.items[x.id]).toMatchObject({
      ownPileId: "my-pile",
      origins: [],
      originalSourceId: other,
    });
    expect(myPile(result.state).sort()).toEqual(["Hades", "x"]);
  });

  it("keeps a gone Item that another Source still delivers", () => {
    const { state, step, sourceId } = fixture();
    const [other] = step({
      kind: "addSource",
      source: { kind: "fake", name: "T", config: {} },
      rows: urls("x"),
    }) as [Id];
    // An Item of S that T also delivers: not possible before milestone G, so set it up by hand.
    const a = itemAt(state(), sourceId, "a");
    const shared: Item = {
      ...a,
      origins: [...a.origins, { sourceId: other, receivedIndex: 1 }],
    };
    const base: State = {
      ...state(),
      items: { ...state().items, [a.id]: shared },
      sources: {
        ...state().sources,
        [other]: {
          ...state().sources[other]!,
          itemIds: [...state().sources[other]!.itemIds, a.id],
        },
      },
    };
    const result = run(base, {
      kind: "refreshSource",
      sourceId,
      rows: urls("c"),
    });
    expect(result.state.items[a.id]).toMatchObject({
      origins: [{ sourceId: other }],
    });
    expect(result.state.items[a.id]).not.toHaveProperty("ownPileId");
    expect(itemAt(result.state, other, "a")).toBeDefined();
    expect(Object.values(result.state.items).map(pathOf).sort()).toEqual([
      "a",
      "c",
      "x",
    ]);
  });

  it("leaves a gone Item that is also in My pile there, without Cards lost", () => {
    const { state, sourceId } = fixture();
    const a = itemAt(state(), sourceId, "a");
    const base: State = {
      ...state(),
      items: { ...state().items, [a.id]: { ...a, ownPileId: "my-pile" } },
    };
    const result = run(base, { kind: "refreshSource", sourceId, rows: [] });
    expect(result.state.items[a.id]).toMatchObject({
      ownPileId: "my-pile",
      origins: [],
    });
    expect(pile(result.state, sourceId)).toEqual([]);
  });

  it("puts ranked Items first by rank, then unranked ones in delivery order, and reorders on rank changes", () => {
    const { state, step, sourceId } = fixture([
      { targetUrl: "https://example.com/a", rank: 3 },
      { targetUrl: "https://example.com/b" },
      { targetUrl: "https://example.com/c", rank: 1 },
      { targetUrl: "https://example.com/d" },
    ]);
    expect(pile(state(), sourceId)).toEqual(["c", "a", "b", "d"]);
    step({
      kind: "refreshSource",
      sourceId,
      rows: [
        { targetUrl: "https://example.com/d", rank: 2 },
        { targetUrl: "https://example.com/a", rank: 1, addedToSourceAt: 5 },
        { targetUrl: "https://example.com/b" },
        { targetUrl: "https://example.com/e", rank: 3 },
        { targetUrl: "https://example.com/c" },
      ],
    });
    expect(pile(state(), sourceId)).toEqual(["a", "d", "e", "b", "c"]);
    expect(itemAt(state(), sourceId, "a").origins).toEqual([
      { sourceId, sourceRank: 1, receivedIndex: 1, addedToSourceAt: 5 },
    ]);
    // A rank that is gone is gone from the origin too.
    expect(itemAt(state(), sourceId, "c").origins).toEqual([
      { sourceId, receivedIndex: 4 },
    ]);
  });

  it("clears the Source's last error", () => {
    const { state, sourceId } = fixture();
    const base: State = {
      ...state(),
      sources: {
        [sourceId]: { ...state().sources[sourceId]!, lastError: "Down." },
      },
    };
    const result = run(base, {
      kind: "refreshSource",
      sourceId,
      rows: urls("a", "b", "c"),
    });
    expect(result.state.sources[sourceId]!.lastError).toBeUndefined();
  });

  it("is undone in one step by History", () => {
    const { state, step, list, sourceId } = fixture();
    step({
      kind: "placeItem",
      itemId: itemAt(state(), sourceId, "a").id,
      listId: list,
      index: 0,
    });
    const history = new History(state(), ctx);
    const before = history.state;
    history.do({ kind: "refreshSource", sourceId, rows: urls("c", "z") });
    expect(myPile(history.state)).toEqual(["a"]);
    history.undo();
    expect(history.state).toEqual(before);
    history.redo();
    expect(pile(history.state, sourceId)).toEqual(["c", "z"]);
  });

  it("stores a row's preview, fetched at the refresh that delivers it, and its catalogQuery, and updates both", () => {
    const row = (title: string, year: number): SourceRow => ({
      targetUrl: "https://boxd.it/1Rk2",
      preview: { title: `${title} (${year})`, site: "Letterboxd" },
      catalogQuery: { title, year },
    });
    const { state, sourceId } = fixture([row("Shaun", 2004)]);
    const added = state().items[state().sources[sourceId]!.itemIds[0]!]!;
    expect(added.preview).toEqual({
      title: "Shaun (2004)",
      site: "Letterboxd",
      fetchedAt: added.createdAt,
    });
    expect(added.catalogQuery).toEqual({ title: "Shaun", year: 2004 });

    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [row("Shaun of the Dead", 2004)],
    });
    const refreshed = result.state.items[added.id]!;
    expect(refreshed.preview?.title).toBe("Shaun of the Dead (2004)");
    expect(refreshed.preview!.fetchedAt).toBeGreaterThan(added.createdAt);
    expect(refreshed.catalogQuery).toEqual({
      title: "Shaun of the Dead",
      year: 2004,
    });
  });

  it("stores a row's fallback preview as never fetched, only on an Item with no preview", () => {
    const row: SourceRow = {
      targetUrl: "https://www.gog.com/en/game/limbo",
      fallbackPreview: {
        title: "LIMBO",
        site: "GOG",
        imageUrl: "https://i/x.png",
      },
      catalogQuery: { gogProductId: "1724299977" },
    };
    const { state, sourceId } = fixture([row]);
    const id = state().sources[sourceId]!.itemIds[0]!;
    const added = state().items[id]!;
    expect(added.preview).toEqual({
      title: "LIMBO",
      site: "GOG",
      imageUrl: "https://i/x.png",
      fetchedAt: NEVER_FETCHED,
    });
    expect(added.catalogQuery).toEqual({ gogProductId: "1724299977" });

    // The page's own preview, once fetched, stays through a refresh.
    const page = { title: "LIMBO on GOG.com", site: "GOG.com", fetchedAt: 5 };
    const base: State = {
      ...state(),
      items: { ...state().items, [id]: { ...added, preview: page } },
    };
    const result = run(base, { kind: "refreshSource", sourceId, rows: [row] });
    expect(result.state.items[id]!.preview).toEqual(page);
  });

  it("keeps the preview of an Item whose Metadata URL isn't its Target URL", () => {
    const row: SourceRow = {
      targetUrl: "https://boxd.it/1Rk2",
      preview: { title: "Shaun of the Dead (2004)", site: "Letterboxd" },
    };
    const { state, sourceId } = fixture([row]);
    const id = state().sources[sourceId]!.itemIds[0]!;
    const tmdb = { title: "Shaun of the Dead", site: "TMDB", fetchedAt: 1 };
    const base: State = {
      ...state(),
      items: {
        ...state().items,
        [id]: {
          ...state().items[id]!,
          metadataMode: "catalog",
          catalogEntry: {
            catalog: "tmdb",
            id: "747",
            url: "https://www.themoviedb.org/movie/747",
          },
          preview: tmdb,
        },
      },
    };
    const result = run(base, { kind: "refreshSource", sourceId, rows: [row] });
    expect(result.state.items[id]!.preview).toEqual(tmdb);
  });

  it("refuses an unknown Source", () => {
    expect(() =>
      apply(
        emptyState(),
        { kind: "refreshSource", sourceId: "nope", rows: [] },
        ctx,
      ),
    ).toThrow(OperationError);
  });
});

describe("deleteSource", () => {
  function placedFixture() {
    const f = fixture();
    const a = itemAt(f.state(), f.sourceId, "a");
    f.step({ kind: "placeItem", itemId: a.id, listId: f.list, index: 0 });
    return { ...f, a };
  }

  it("with Keep Cards, turns Items with Cards into Orphans and deletes the rest", () => {
    const { state, sourceId, list, a } = placedFixture();
    expect(cardsOnlyFromSource(state(), sourceId)).toBe(1);
    const result = run(state(), {
      kind: "deleteSource",
      sourceId,
      keepCards: true,
    });
    expect(result.state.sources[sourceId]).toBeUndefined();
    expect(Object.keys(result.state.items)).toEqual([a.id]);
    expect(result.state.items[a.id]).toMatchObject({
      ownPileId: "my-pile",
      origins: [],
      originalSourceId: sourceId,
    });
    expect(result.state.lists[list]!.cardIds).toHaveLength(1);
  });

  it("drops the Source's Pile filter and keeps the others', and undoing brings it back", () => {
    const { state, sourceId } = placedFixture();
    const before = state();
    const pileFilters = {
      [sourceId]: { hasDemo: "include" },
      [MY_PILE_ID]: { onSale: "exclude" },
    } as const;
    const result = run(
      { ...before, settings: { ...before.settings, pileFilters } },
      { kind: "deleteSource", sourceId, keepCards: true },
    );
    expect(result.state.settings.pileFilters).toEqual({
      [MY_PILE_ID]: { onSale: "exclude" },
    });
    expect(
      run(result.state, result.inverse).state.settings.pileFilters,
    ).toEqual(pileFilters);
  });

  it("undoing and redoing it leaves the other Piles' sorts and filters as they are by then (§9)", () => {
    const { state, sourceId } = placedFixture();
    const before = state();
    const filter = { hasDemo: "include" } as const;
    const sort = { field: "title", direction: "asc" } as const;
    const withViews = (
      of: State,
      pileFilters: State["settings"]["pileFilters"],
      pileSorts: State["settings"]["pileSorts"],
    ): State => ({
      ...of,
      settings: { ...of.settings, pileFilters, pileSorts },
    });
    const deleted = run(
      withViews(
        before,
        { [sourceId]: filter, [MY_PILE_ID]: { onSale: "exclude" } },
        { [sourceId]: sort },
      ),
      { kind: "deleteSource", sourceId, keepCards: true },
    );
    const mine = { [MY_PILE_ID]: { released: "include" } } as const;
    const mySort = { [MY_PILE_ID]: { ...sort, direction: "desc" } } as const;
    const undone = run(withViews(deleted.state, mine, mySort), deleted.inverse);
    expect(undone.state.settings).toMatchObject({
      pileFilters: { [sourceId]: filter, ...mine },
      pileSorts: { [sourceId]: sort, ...mySort },
    });
    const redone = run(
      withViews(
        undone.state,
        { [sourceId]: filter },
        {
          [sourceId]: sort,
        },
      ),
      undone.inverse,
    );
    expect(redone.state.settings.pileFilters).toEqual({});
    expect(redone.state.settings.pileSorts).toEqual({});
  });

  it("drops the Source's Pile sort, and undoing brings it back", () => {
    const { state, sourceId } = placedFixture();
    const sort = { field: "title", direction: "desc" } as const;
    const before = state();
    const sorted = {
      ...before,
      settings: { ...before.settings, pileSorts: { [sourceId]: sort } },
    };
    const result = run(sorted, {
      kind: "deleteSource",
      sourceId,
      keepCards: true,
    });
    expect(result.state.settings.pileSorts).toEqual({});
    expect(run(result.state, result.inverse).state.settings.pileSorts).toEqual({
      [sourceId]: sort,
    });
  });

  it("setPileColor colours a Source's Pile and My pile, and deleting the Source drops its colour (§7.7)", () => {
    const { state, sourceId } = placedFixture();
    const first = run(state(), {
      kind: "setPileColor",
      pileId: sourceId,
      color: "teal",
    });
    const both = run(first.state, {
      kind: "setPileColor",
      pileId: MY_PILE_ID,
      color: "#1a2b3c",
    });
    expect(both.state.settings.pileColors).toEqual({
      [sourceId]: "teal",
      [MY_PILE_ID]: "#1a2b3c",
    });
    expect(run(first.state, first.inverse).state.settings.pileColors).toEqual(
      {},
    );
    const cleared = run(both.state, {
      kind: "setPileColor",
      pileId: MY_PILE_ID,
      color: null,
    });
    expect(cleared.state.settings.pileColors).toEqual({ [sourceId]: "teal" });

    const deleted = run(both.state, {
      kind: "deleteSource",
      sourceId,
      keepCards: true,
    });
    expect(deleted.state.settings.pileColors).toEqual({
      [MY_PILE_ID]: "#1a2b3c",
    });
    expect(
      run(deleted.state, deleted.inverse).state.settings.pileColors,
    ).toEqual(both.state.settings.pileColors);
  });

  it("setPileColor refuses another value and an unknown Pile", () => {
    const { state, sourceId } = placedFixture();
    expect(() =>
      run(state(), {
        kind: "setPileColor",
        pileId: sourceId,
        color: "wheat" as "teal",
      }),
    ).toThrow("A Pile colour");
    expect(() =>
      run(state(), { kind: "setPileColor", pileId: "gone", color: "teal" }),
    ).toThrow('No Pile has the id "gone"');
  });

  it("with Delete Cards, deletes its Items and their Cards", () => {
    const { state, sourceId, list } = placedFixture();
    const result = run(state(), {
      kind: "deleteSource",
      sourceId,
      keepCards: false,
    });
    expect(result.state.items).toEqual({});
    expect(result.state.cards).toEqual({});
    expect(result.state.lists[list]!.cardIds).toEqual([]);
  });

  it("keeps Items that are also in My pile, with their Cards", () => {
    const { state, sourceId, list, a } = placedFixture();
    const base: State = {
      ...state(),
      items: { ...state().items, [a.id]: { ...a, ownPileId: "my-pile" } },
    };
    expect(cardsOnlyFromSource(base, sourceId)).toBe(0);
    const result = run(base, {
      kind: "deleteSource",
      sourceId,
      keepCards: false,
    });
    expect(Object.keys(result.state.items)).toEqual([a.id]);
    expect(result.state.lists[list]!.cardIds).toHaveLength(1);
  });
});

describe("renameSource and setSourceOptions", () => {
  it("renames, and refuses a name that is too long", () => {
    const { state, sourceId } = fixture();
    const result = run(state(), {
      kind: "renameSource",
      sourceId,
      name: "New",
    });
    expect(result.state.sources[sourceId]!.name).toBe("New");
    expect(() =>
      apply(
        state(),
        { kind: "renameSource", sourceId, name: "x".repeat(201) },
        ctx,
      ),
    ).toThrow(OperationError);
  });

  it("changes only the options given", () => {
    const { state, step, sourceId } = fixture();
    step({
      kind: "setSourceOptions",
      sourceId,
      options: { useSharedMetadata: true, type: "game" },
    });
    const result = run(state(), {
      kind: "setSourceOptions",
      sourceId,
      options: { autoRefresh: true, config: { rows: "b" } },
    });
    expect(result.state.sources[sourceId]).toMatchObject({
      autoRefresh: true,
      config: { rows: "b" },
      type: "game",
      useSharedMetadata: true,
    });
  });
});

describe("film links in a text file (§5.5.3)", () => {
  const imdb = "https://www.imdb.com/title/tt0113277/";
  const letterboxd = "https://letterboxd.com/film/heat-1995/";
  const short = "https://boxd.it/2bg8";
  const steam = "https://store.steampowered.com/app/620/";
  const rows: SourceRow[] = [
    { targetUrl: imdb },
    { targetUrl: letterboxd },
    { targetUrl: steam },
    { targetUrl: "https://www.imdb.com/name/nm0000134/" },
    { text: "Heat" },
  ];
  const added = (
    kind: "text-file" | "fake",
    useSharedMetadata = false,
  ): { state: State; sourceId: Id } => {
    const { state, createdIds } = run(emptyState(), {
      kind: "addSource",
      source: { kind, name: "S", config: {}, useSharedMetadata },
      rows,
    });
    return { state, sourceId: createdIds[0]! };
  };
  const modes = (state: State, sourceId: Id) =>
    state.sources[sourceId]!.itemIds.map((id) => state.items[id]!.metadataMode);
  const filmsOnly = ["catalog", "catalog", "target", "target", "target"];

  it("take the catalog's preview, and no other line does", () => {
    const { state, sourceId } = added("text-file");
    expect(modes(state, sourceId)).toEqual(filmsOnly);
    expect(state.sources[sourceId]!.useSharedMetadata).toBe(false);
    const [first] = state.sources[sourceId]!.itemIds;
    expect(state.items[first!]!.type).toBe("film");
  });

  it("keep the Type they imply, and the Source's is for the other lines", () => {
    const types = (kind: "text-file" | "fake") => {
      const { state, createdIds } = run(emptyState(), {
        kind: "addSource",
        source: { kind, name: "S", config: {}, type: "book" },
        rows,
      });
      const sourceId = createdIds[0]!;
      const of = (s: State) =>
        s.sources[sourceId]!.itemIds.map((id) => s.items[id]!.type);
      const applied = run(state, { kind: "applyImportOptions", sourceId });
      expect(of(applied.state)).toEqual(of(state));
      return of(state);
    };
    expect(types("text-file")).toEqual([
      "film",
      "film",
      "game",
      "book",
      "book",
    ]);
    expect(new Set(types("fake"))).toEqual(new Set(["book"]));
  });

  it("don't in a Source of another kind", () => {
    const { state, sourceId } = added("fake");
    expect(new Set(modes(state, sourceId))).toEqual(new Set(["target"]));
  });

  it("take it from a refresh that adds them, which keeps a mode the user changed", () => {
    const { state, sourceId } = added("text-file");
    const [first] = state.sources[sourceId]!.itemIds;
    const edited = run(state, {
      kind: "editItem",
      itemId: first!,
      metadataMode: "target",
    }).state;
    const refreshed = run(edited, {
      kind: "refreshSource",
      sourceId,
      rows: [...rows, { targetUrl: short }],
    }).state;
    expect(modes(refreshed, sourceId)).toEqual([
      "target",
      ...filmsOnly.slice(1),
      "catalog",
    ]);
  });

  it("keep it when the Source's option is applied off, while on gives it to every link", () => {
    const { state, sourceId } = added("text-file", true);
    expect(modes(state, sourceId)).toEqual([
      "catalog",
      "catalog",
      "catalog",
      "catalog",
      "target",
    ]);
    const off = run(state, {
      kind: "setSourceOptions",
      sourceId,
      options: { useSharedMetadata: false },
    }).state;
    const applied = run(off, { kind: "applyImportOptions", sourceId }).state;
    expect(modes(applied, sourceId)).toEqual(filmsOnly);
  });
});

describe("applyImportOptions", () => {
  const steam = "https://store.steampowered.com/app/1/";
  const plain = "https://example.com/a";

  it("gives every Item of the Pile the Source's Type and metadata mode, in one undoable operation", () => {
    const { state, step, sourceId } = fixture([
      { targetUrl: steam },
      { targetUrl: plain },
      { text: "Hades" },
    ]);
    const [a, b, text] = state().sources[sourceId]!.itemIds as [Id, Id, Id];
    // The user overrode two of them.
    step({ kind: "editItem", itemId: a, type: "book" });
    step({ kind: "editItem", itemId: b, metadataMode: "catalog" });
    step({
      kind: "setSourceOptions",
      sourceId,
      options: { type: "film", useSharedMetadata: true },
    });

    const film = run(state(), { kind: "applyImportOptions", sourceId });
    for (const id of [a, b])
      expect(film.state.items[id]).toMatchObject({
        type: "film",
        metadataMode: "catalog",
      });
    // A Plain-text Item takes the Type but has no Metadata URL.
    expect(film.state.items[text]).toMatchObject({
      type: "film",
      metadataMode: "target",
    });

    // A `mixed` Source gives each Item the Type its URL implies, or none.
    const mixed = apply(
      film.state,
      {
        kind: "setSourceOptions",
        sourceId,
        options: { type: "mixed", useSharedMetadata: false },
      },
      ctx,
    ).state;
    const result = run(mixed, { kind: "applyImportOptions", sourceId });
    expect(result.state.items[a]).toMatchObject({
      type: "game",
      metadataMode: "target",
    });
    expect("type" in result.state.items[b]!).toBe(false);
    expect("type" in result.state.items[text]!).toBe(false);
  });

  it("changes an Item that is also in another Pile there too, and leaves other Items alone", () => {
    const { state, step, sourceId } = fixture(urls("a", "b"));
    const [other] = step({
      kind: "addSource",
      source: { kind: "fake", name: "T", config: {} },
      rows: urls("c"),
    }) as [Id];
    step({ kind: "setSourceOptions", sourceId, options: { type: "game" } });
    // "b" is merged into T's Pile too, as milestone G's merge does.
    const b = itemAt(state(), sourceId, "b");
    const t = state().sources[other]!;
    const shared: State = {
      ...state(),
      items: {
        ...state().items,
        [b.id]: {
          ...b,
          origins: [...b.origins, { sourceId: other, receivedIndex: 1 }],
        },
      },
      sources: {
        ...state().sources,
        [other]: { ...t, itemIds: [...t.itemIds, b.id] },
      },
    };
    expect(itemsInOtherPiles(state(), sourceId)).toBe(0);
    expect(itemsInOtherPiles(shared, sourceId)).toBe(1);
    expect(itemsInOtherPiles(shared, other)).toBe(1);
    const result = run(shared, { kind: "applyImportOptions", sourceId });
    expect(itemAt(result.state, other, "b").type).toBe("game");
    expect(itemAt(result.state, other, "c").type).toBeUndefined();
    expect(itemAt(result.state, sourceId, "a").type).toBe("game");
  });

  it("changes nothing when every Item already has the options", () => {
    const { state, sourceId } = fixture();
    expect(
      apply(state(), { kind: "applyImportOptions", sourceId }, ctx).changed,
    ).toBe(false);
  });
});

describe("pileOrder and contentKey", () => {
  it("lists Items that don't name the Source last, in stored order", () => {
    const { state, sourceId } = fixture();
    const source = state().sources[sourceId]!;
    const [a, b] = source.itemIds as [Id, Id];
    const items = {
      ...state().items,
      [a]: { ...state().items[a]!, origins: [] },
    };
    expect(
      pileOrder({ id: sourceId, itemIds: [a, b] }, items).map((i) => i.id),
    ).toEqual([b, a]);
  });

  it("tells a text from a URL with the same characters", () => {
    expect(contentKey({ text: "https://example.com/a" })).not.toBe(
      contentKey({ targetUrl: "https://example.com/a" }),
    );
  });
});

describe("the Letterboxd diary: top-up and identity by title and year", () => {
  /** A ZIP row: a `boxd.it` link, the film's title and year, and a rank from its watched date. */
  const zipRow = (code: string, title: string, year: number, rank?: number) =>
    ({
      targetUrl: `https://boxd.it/${code}`,
      catalogQuery: { title, year },
      preview: { title: `${title} (${year})`, site: "Letterboxd" },
      ...(rank === undefined ? {} : { rank }),
    }) satisfies SourceRow;
  /** A feed row: a `letterboxd.com/film/` link, and the film's TMDB entry. */
  const feedRow = (slug: string, title: string, year: number, rank: number) =>
    ({
      targetUrl: `https://letterboxd.com/film/${slug}/`,
      catalogQuery: { title, year },
      catalogEntry: {
        catalog: "tmdb",
        id: String(year),
        url: `https://www.themoviedb.org/movie/${year}`,
      },
      preview: { title: `${title} (${year})`, site: "Letterboxd" },
      rank,
    }) satisfies SourceRow;

  /** A Board with one List, and a diary Source delivering Hot Fuzz and Arrival from a ZIP. */
  function diary() {
    let state = emptyState();
    const step = (op: Operation) => {
      const result = apply(state, op, ctx);
      state = result.state;
      return result.createdIds;
    };
    const [board] = step({ kind: "createBoard", name: "B" }) as [Id];
    const [list] = step({ kind: "addList", boardId: board, title: "L" }) as [
      Id,
    ];
    const [sourceId] = step({
      kind: "addSource",
      source: {
        kind: "letterboxd-diary",
        name: "Diary",
        config: {},
        type: "film",
        useSharedMetadata: true,
      },
      rows: [
        zipRow("aa", "Arrival", 2016, -20),
        zipRow("hf", "Hot Fuzz", 2007, -10),
      ],
    }) as [Id];
    return { state: () => state, step, list, sourceId };
  }
  const titles = (state: State, sourceId: Id) =>
    state.sources[sourceId]!.itemIds.map(
      (id) =>
        (state.items[id]!.catalogQuery as TitleYearQuery | undefined)?.title,
    );

  it("adds a new film among the Items by rank, with its catalog entry", () => {
    const { state, sourceId } = diary();
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [feedRow("dune-2021", "Dune", 2021, -30)],
    });
    expect(titles(result.state, sourceId)).toEqual([
      "Dune",
      "Arrival",
      "Hot Fuzz",
    ]);
    const [dune] = result.createdIds as [Id];
    expect(result.state.items[dune]).toMatchObject({
      targetUrl: "https://letterboxd.com/film/dune-2021/",
      type: "film",
      metadataMode: "catalog",
      catalogEntry: { catalog: "tmdb", id: "2021" },
      catalogQuery: { title: "Dune", year: 2021 },
      origins: [{ sourceId, sourceRank: -30, receivedIndex: 2 }],
    });
    expect(result.state.sources[sourceId]!.lastRefreshedAt).toBe(
      result.state.items[dune]!.createdAt,
    );
  });

  it("keeps a film already in the Pile as it is, paired with its ZIP row by title and year", () => {
    const { state, sourceId } = diary();
    const before = state().sources[sourceId]!.itemIds.map(
      (id) => state().items[id]!,
    );
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      // A rewatch: a newer date than the ZIP's, and the title escaped as the feed escapes it.
      rows: [feedRow("hot-fuzz", "Hot&#32;Fuzz", 2007, -40)],
    });
    expect(result.createdIds).toEqual([]);
    expect(
      result.state.sources[sourceId]!.itemIds.map(
        (id) => result.state.items[id],
      ),
    ).toEqual(before);
  });

  it("keeps films missing from the feed, and never reranks", () => {
    const { state, sourceId } = diary();
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [],
    });
    expect(titles(result.state, sourceId)).toEqual(["Arrival", "Hot Fuzz"]);
  });

  it("pairs titles that differ only in Unicode normalization, but not in case or year", () => {
    const { state, sourceId } = diary();
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [
        feedRow("arrival-2016", "Arrival".normalize("NFD"), 2016, -1),
        feedRow("hot-fuzz-lower", "hot fuzz", 2007, -2),
        feedRow("arrival-1996", "Arrival", 1996, -3),
      ],
    });
    // The NFD "Arrival" paired with the ZIP's; the others are new, ranked after the ZIP's films.
    expect(titles(result.state, sourceId)).toEqual([
      "Arrival",
      "Hot Fuzz",
      "Arrival",
      "hot fuzz",
    ]);
    expect(result.createdIds).toHaveLength(2);
  });

  it("keeps the feed's Item and its Cards on a ZIP refresh, giving it the row's boxd.it URL", () => {
    const { state, step, list, sourceId } = diary();
    const [dune] = step({
      kind: "topUpSource",
      sourceId,
      rows: [feedRow("dune-2021", "Dune", 2021, -30)],
    }) as [Id];
    step({ kind: "placeItem", itemId: dune, listId: list, index: 0 });
    const cards = state().lists[list]!.cardIds;
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [
        zipRow("du", "Dune", 2021, -30),
        zipRow("aa", "Arrival", 2016, -20),
        zipRow("hf", "Hot Fuzz", 2007, -10),
      ],
    });
    expect(result.createdIds).toEqual([]);
    expect(result.state.items[dune]).toMatchObject({
      targetUrl: "https://boxd.it/du",
      catalogEntry: { catalog: "tmdb", id: "2021" },
    });
    expect(result.state.lists[list]!.cardIds).toEqual(cards);
    expect(titles(result.state, sourceId)).toEqual([
      "Dune",
      "Arrival",
      "Hot Fuzz",
    ]);
  });

  it("re-adopts an Orphan of the Source, Cards and all", () => {
    const { state, step, list, sourceId } = diary();
    const arrival = state().sources[sourceId]!.itemIds[0] as Id;
    step({ kind: "placeItem", itemId: arrival, listId: list, index: 0 });
    step({
      kind: "refreshSource",
      sourceId,
      rows: [zipRow("hf", "Hot Fuzz", 2007, -10)],
    });
    expect(state().items[arrival]!.ownPileId).toBe("my-pile");
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [feedRow("arrival-2016", "Arrival", 2016, -20)],
    });
    expect(result.createdIds).toEqual([]);
    expect(result.state.items[arrival]).toMatchObject({
      targetUrl: "https://boxd.it/aa",
      origins: [{ sourceId, sourceRank: -20 }],
      catalogEntry: { catalog: "tmdb", id: "2016" },
    });
    expect(result.state.items[arrival]).not.toHaveProperty("ownPileId");
    expect(titles(result.state, sourceId)).toEqual(["Arrival", "Hot Fuzz"]);
    expect(result.state.lists[list]!.cardIds).toHaveLength(1);
  });

  it("is undone in one step", () => {
    const { state, sourceId } = diary();
    const history = new History(state(), ctx);
    const before = history.state;
    history.do({
      kind: "topUpSource",
      sourceId,
      rows: [
        feedRow("dune-2021", "Dune", 2021, -30),
        feedRow("blade-runner-2049", "Blade Runner 2049", 2017, -25),
      ],
    });
    expect(titles(history.state, sourceId)).toHaveLength(4);
    history.undo();
    expect(history.state).toEqual(before);
    history.redo();
    expect(titles(history.state, sourceId)).toEqual([
      "Dune",
      "Blade Runner 2049",
      "Arrival",
      "Hot Fuzz",
    ]);
  });

  it("still tells other Sources' Items apart by URL", () => {
    const { state, sourceId } = fixture([
      {
        targetUrl: "https://example.com/a",
        catalogQuery: { title: "A", year: 1 },
      },
    ]);
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [
        {
          targetUrl: "https://example.com/b",
          catalogQuery: { title: "A", year: 1 },
        },
      ],
    });
    expect(pile(result.state, sourceId)).toEqual(["a", "b"]);
  });
});

describe("Own ratings and likes on the origin", () => {
  const DAY = 86_400_000;
  const film = (
    path: string,
    own: Pick<SourceRow, "ownRating" | "ownRatedAt" | "liked"> = {},
  ): SourceRow => ({ targetUrl: `https://boxd.it/${path}`, ...own });
  const originOf = (state: State, sourceId: Id, path: string) =>
    itemAt(state, sourceId, path).origins.find((o) => o.sourceId === sourceId);

  it("keeps a row's Own rating, its date and like on the origin, and nothing for an unrated, unliked row", () => {
    const { state, sourceId } = fixture([
      film("a", { ownRating: 70, ownRatedAt: DAY, liked: true }),
      film("b"),
    ]);
    expect(originOf(state(), sourceId, "a")).toMatchObject({
      ownRating: 70,
      ownRatedAt: DAY,
      liked: true,
    });
    const b = originOf(state(), sourceId, "b")!;
    expect(Object.keys(b)).not.toContain("ownRating");
    expect(Object.keys(b)).not.toContain("ownRatedAt");
    expect(Object.keys(b)).not.toContain("liked");
  });

  it("replaces them on every refresh, removing a rating and a like the Source no longer has; Undo brings them back", () => {
    const { state, sourceId } = fixture([
      film("a", { ownRating: 70, ownRatedAt: DAY, liked: true }),
      film("b", { ownRating: 40 }),
    ]);
    const history = new History(state(), ctx);
    const before = history.state;
    history.do({
      kind: "refreshSource",
      sourceId,
      rows: [film("a"), film("b", { ownRating: 100, ownRatedAt: 2 * DAY })],
    });
    const a = originOf(history.state, sourceId, "a")!;
    expect(Object.keys(a)).not.toContain("ownRating");
    expect(Object.keys(a)).not.toContain("liked");
    expect(originOf(history.state, sourceId, "b")).toMatchObject({
      ownRating: 100,
      ownRatedAt: 2 * DAY,
    });
    history.undo();
    expect(history.state).toEqual(before);
    expect(originOf(history.state, sourceId, "a")).toMatchObject({
      ownRating: 70,
      liked: true,
    });
  });

  it("checks a refresh that changes only a rating restores exactly", () => {
    const { state, sourceId } = fixture([film("a", { ownRating: 70 })]);
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [film("a", { ownRating: 80 })],
    });
    expect(originOf(result.state, sourceId, "a")?.ownRating).toBe(80);
  });

  describe("a top-up", () => {
    const held = () =>
      fixture([
        film("a", { ownRating: 70, ownRatedAt: 10 * DAY, liked: true }),
        film("b"),
      ]);

    it("gives an Item the Pile holds the row's newer rating and its like", () => {
      const { state, sourceId } = held();
      const result = run(state(), {
        kind: "topUpSource",
        sourceId,
        rows: [
          film("a", { ownRating: 90, ownRatedAt: 11 * DAY }),
          film("b", { ownRating: 30, ownRatedAt: DAY, liked: true }),
        ],
      });
      const a = originOf(result.state, sourceId, "a")!;
      expect(a).toMatchObject({ ownRating: 90, ownRatedAt: 11 * DAY });
      expect(Object.keys(a)).not.toContain("liked");
      expect(originOf(result.state, sourceId, "b")).toMatchObject({
        ownRating: 30,
        ownRatedAt: DAY,
        liked: true,
      });
      // The Items keep their rank and place.
      expect(pile(result.state, sourceId)).toEqual(["a", "b"]);
    });

    it("keeps a rating dated later than the row's, and one the row lacks", () => {
      const { state, sourceId } = held();
      const older = run(state(), {
        kind: "topUpSource",
        sourceId,
        rows: [film("a", { ownRating: 20, ownRatedAt: 9 * DAY, liked: true })],
      });
      expect(originOf(older.state, sourceId, "a")).toMatchObject({
        ownRating: 70,
        ownRatedAt: 10 * DAY,
      });
      const unrated = run(state(), {
        kind: "topUpSource",
        sourceId,
        rows: [film("a", { liked: true })],
      });
      expect(originOf(unrated.state, sourceId, "a")).toEqual(
        originOf(state(), sourceId, "a"),
      );
      expect(unrated.state.items).toEqual(state().items);
    });

    it("lets a row's rating of the same day win, and replaces an undated rating", () => {
      const { state, sourceId } = fixture([
        film("a", { ownRating: 70, ownRatedAt: DAY }),
        film("b", { ownRating: 70 }),
      ]);
      const result = run(state(), {
        kind: "topUpSource",
        sourceId,
        rows: [
          film("a", { ownRating: 60, ownRatedAt: DAY }),
          film("b", { ownRating: 50 }),
        ],
      });
      expect(originOf(result.state, sourceId, "a")?.ownRating).toBe(60);
      expect(originOf(result.state, sourceId, "b")?.ownRating).toBe(50);
    });

    it("tops up only the first of rows repeating one identity", () => {
      const { state, sourceId } = held();
      const result = run(state(), {
        kind: "topUpSource",
        sourceId,
        rows: [
          film("b", { ownRating: 30 }),
          film("b", { ownRating: 90, liked: true }),
        ],
      });
      expect(originOf(result.state, sourceId, "b")).toEqual(
        expect.objectContaining({ ownRating: 30 }),
      );
      expect(Object.keys(originOf(result.state, sourceId, "b")!)).not.toContain(
        "liked",
      );
    });
  });
});

describe("User tags a Source delivers, on the origin", () => {
  const film = (path: string, userTags?: string[]): SourceRow => ({
    targetUrl: `https://boxd.it/${path}`,
    ...(userTags === undefined ? {} : { userTags }),
  });

  it("keeps a row's tags on its origin, each once, and none for a row without", () => {
    const { state, sourceId } = fixture([
      film("a", [" cinema", "IMAX", "imax", ""]),
      film("b"),
    ]);
    expect(itemAt(state(), sourceId, "a").origins[0]?.userTags).toEqual([
      "cinema",
      "IMAX",
    ]);
    expect(
      Object.keys(itemAt(state(), sourceId, "b").origins[0]!),
    ).not.toContain("userTags");
  });

  it("on a refresh replaces the Source's tags and leaves the user's own; Undo brings them back", () => {
    const { state, step, sourceId } = fixture([film("a", ["cinema", "imax"])]);
    const id = itemAt(state(), sourceId, "a").id;
    // The user adds a tag in sortpile, and removes one of their own.
    step({ kind: "editItem", itemId: id, userTags: ["mine", "gone"] });
    step({ kind: "editItem", itemId: id, userTags: ["mine"] });
    const history = new History(state(), ctx);
    const before = history.state;
    // On Letterboxd, "imax" is removed and "rewatch" added.
    history.do({
      kind: "refreshSource",
      sourceId,
      rows: [film("a", ["cinema", "rewatch"])],
    });
    const item = itemAt(history.state, sourceId, "a");
    expect(item.userTags).toEqual(["mine"]);
    expect(item.origins[0]?.userTags).toEqual(["cinema", "rewatch"]);
    expect(allUserTags(item)).toEqual(["mine", "cinema", "rewatch"]);
    history.do({ kind: "refreshSource", sourceId, rows: [film("a")] });
    expect(allUserTags(itemAt(history.state, sourceId, "a"))).toEqual(["mine"]);
    history.undo();
    history.undo();
    expect(history.state).toEqual(before);
  });

  it("is left alone by a top-up, whose rows bring none", () => {
    const { state, sourceId } = fixture([film("a", ["cinema"])]);
    const result = run(state(), {
      kind: "topUpSource",
      sourceId,
      rows: [{ ...film("a"), liked: true }],
    });
    expect(itemAt(result.state, sourceId, "a").origins[0]).toMatchObject({
      liked: true,
      userTags: ["cinema"],
    });
  });
});

describe("a full refresh and a newer Own rating", () => {
  const DAY = 86_400_000;
  const film = (
    path: string,
    own: Pick<SourceRow, "ownRating" | "ownRatedAt"> = {},
  ): SourceRow => ({ targetUrl: `https://boxd.it/${path}`, ...own });
  const originOf = (state: State, sourceId: Id, path: string) =>
    itemAt(state, sourceId, path).origins.find((o) => o.sourceId === sourceId);

  it("keeps a rating dated later than an older export's rating or unrated day", () => {
    const { state, sourceId } = fixture([
      film("a", { ownRating: 90, ownRatedAt: 20 * DAY }),
      film("b", { ownRating: 80, ownRatedAt: 20 * DAY }),
    ]);
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [
        film("a", { ownRating: 50, ownRatedAt: 10 * DAY }),
        film("b", { ownRatedAt: 15 * DAY }),
      ],
    });
    expect(originOf(result.state, sourceId, "a")).toMatchObject({
      ownRating: 90,
      ownRatedAt: 20 * DAY,
    });
    expect(originOf(result.state, sourceId, "b")).toMatchObject({
      ownRating: 80,
      ownRatedAt: 20 * DAY,
    });
  });

  it("takes a newer export's rating, and clears a rating a newer export no longer has", () => {
    const { state, sourceId } = fixture([
      film("a", { ownRating: 90, ownRatedAt: 10 * DAY }),
      film("b", { ownRating: 80, ownRatedAt: 10 * DAY }),
      film("c", { ownRating: 70 }),
    ]);
    const result = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [
        film("a", { ownRating: 50, ownRatedAt: 10 * DAY }),
        film("b", { ownRatedAt: 12 * DAY }),
        film("c"),
      ],
    });
    expect(originOf(result.state, sourceId, "a")).toMatchObject({
      ownRating: 50,
    });
    for (const path of ["b", "c"]) {
      const origin = originOf(result.state, sourceId, path)!;
      expect(Object.keys(origin)).not.toContain("ownRating");
      expect(Object.keys(origin)).not.toContain("ownRatedAt");
    }
  });
});

describe("a book row's title (§5.5.5)", () => {
  const targetUrl = "https://www.goodreads.com/book/show/1371";
  const row = (title: string): SourceRow => ({
    targetUrl,
    catalogQuery: { isbn: "9780140275360", goodreadsId: "1371" },
    rowTitle: { title, authors: ["Homer"] },
  });
  const only = (state: State) => Object.values(state.items)[0]!;

  it("is kept on the Item, and a refresh brings the newer one", () => {
    const { state, sourceId } = fixture([row("Iliad")]);
    expect(only(state()).rowTitle).toEqual({
      title: "Iliad",
      authors: ["Homer"],
    });
    const refreshed = run(state(), {
      kind: "refreshSource",
      sourceId,
      rows: [row("The Iliad")],
    });
    expect(only(refreshed.state).rowTitle?.title).toBe("The Iliad");
  });

  it("goes with the book's query when the Item gets another Target URL", () => {
    const { state } = fixture([row("Iliad")]);
    const edited = run(state(), {
      kind: "editItem",
      itemId: only(state()).id,
      targetUrl: "https://openlibrary.org/works/OL1W",
    });
    expect(only(edited.state)).not.toHaveProperty("rowTitle");
    expect(only(edited.state)).not.toHaveProperty("catalogQuery");
  });
});
