import { describe, expect, it } from "vitest";
import { fromBackup, toBackup } from "../backup/backup.ts";
import { cardTitle } from "../model/item.ts";
import { sequentialIds, type Context } from "../model/ids.ts";
import { emptyState } from "../model/state.ts";
import type { Id } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import { History } from "./history.ts";
import type { Operation } from "./operation.ts";

/**
 * A locked Board "Sale" with a stacked Column ("Buy" over "Maybe") and "Later", and an unlocked "Other"
 * with "There". Hades is on both Boards, Tunic on "Sale" only, and Celeste is in My pile alone.
 */
function setup() {
  let time = 1;
  const ctx: Context = { newId: sequentialIds("id"), now: () => time++ };
  const history = new History(emptyState(), ctx);
  const step = (op: Operation): readonly Id[] => history.do(op).createdIds;
  const [sale] = step({ kind: "createBoard", name: "Sale" }) as [Id];
  const [other] = step({ kind: "createBoard", name: "Other" }) as [Id];
  const list = (boardId: Id, title: string) =>
    step({ kind: "addList", boardId, title }) as [Id, Id];
  const [buy, column] = list(sale, "Buy");
  const [maybe] = list(sale, "Maybe");
  const [later, laterColumn] = list(sale, "Later");
  const [there] = list(other, "There");
  step({ kind: "moveList", listId: maybe, toColumnId: column, toIndex: 1 });
  const [hades, tunic, hadesCard, tunicCard] = step({
    kind: "addItemsFromLines",
    listId: buy,
    text: "Hades\nTunic",
  }) as [Id, Id, Id, Id];
  const [celeste] = step({ kind: "addItemsFromLines", text: "Celeste" }) as [
    Id,
  ];
  const [otherCard] = step({
    kind: "placeItem",
    itemId: hades,
    listId: there,
    index: 0,
  }) as [Id];
  step({ kind: "setBoardLocked", boardId: sale, locked: true });
  return {
    history,
    step,
    ...{ sale, other, buy, maybe, later, there, column, laterColumn },
    ...{ hades, tunic, celeste, hadesCard, tunicCard, otherCard },
  };
}
type Setup = ReturnType<typeof setup>;

describe("a locked Board (§3.6)", () => {
  const refused: [string, (s: Setup) => Operation][] = [
    [
      "renameBoard",
      (s) => ({ kind: "renameBoard", boardId: s.sale, name: "" }),
    ],
    ["deleteBoard", (s) => ({ kind: "deleteBoard", boardId: s.sale })],
    ["addList", (s) => ({ kind: "addList", boardId: s.sale, title: "New" })],
    ["renameList", (s) => ({ kind: "renameList", listId: s.buy, title: "X" })],
    [
      "setListColor",
      (s) => ({ kind: "setListColor", listId: s.buy, color: "red" }),
    ],
    [
      "deleteList",
      (s) => ({ kind: "deleteList", listId: s.later, keepItems: true }),
    ],
    [
      "moveColumn",
      (s) => ({ kind: "moveColumn", columnId: s.laterColumn, toIndex: 0 }),
    ],
    [
      "moveList",
      (s) => ({ kind: "moveList", listId: s.maybe, newColumnAt: 2 }),
    ],
    [
      "moveListToBoard, from it",
      (s) => ({ kind: "moveListToBoard", listId: s.later, toBoardId: s.other }),
    ],
    [
      "moveListToBoard, to it",
      (s) => ({ kind: "moveListToBoard", listId: s.there, toBoardId: s.sale }),
    ],
    [
      "addItemsFromLines",
      (s) => ({ kind: "addItemsFromLines", listId: s.buy, text: "Ori" }),
    ],
    [
      "placeItem",
      (s) => ({
        kind: "placeItem",
        itemId: s.celeste,
        listId: s.buy,
        index: 0,
      }),
    ],
    [
      "placeItems",
      (s) => ({ kind: "placeItems", itemIds: [s.celeste], listId: s.buy }),
    ],
    [
      "placeItemsInNewList",
      (s) => ({
        kind: "placeItemsInNewList",
        itemIds: [s.celeste],
        boardId: s.sale,
        title: "New",
      }),
    ],
    [
      "moveCard",
      (s) => ({
        kind: "moveCard",
        cardId: s.hadesCard,
        toListId: s.buy,
        toIndex: 1,
      }),
    ],
    [
      "moveCards",
      (s) => ({
        kind: "moveCards",
        moves: [{ cardId: s.hadesCard, toListId: s.later, toIndex: 0 }],
      }),
    ],
    ["deleteCard", (s) => ({ kind: "deleteCard", cardId: s.hadesCard })],
    [
      "editCard, checked",
      (s) => ({ kind: "editCard", cardId: s.hadesCard, checked: true }),
    ],
    [
      "editCard, title",
      (s) => ({ kind: "editCard", cardId: s.hadesCard, titleOverride: "X" }),
    ],
    [
      "editCard, a title override that reads the same",
      (s) => ({
        kind: "editCard",
        cardId: s.hadesCard,
        titleOverride: "Hades",
      }),
    ],
    [
      "deleteItem of a Card there",
      (s) => ({ kind: "deleteItem", itemId: s.hades }),
    ],
    [
      "deleteList on another Board, with the Item of a Card there",
      (s) => ({ kind: "deleteList", listId: s.there, keepItems: false }),
    ],
    [
      "a batch that unlocks it first",
      (s) => ({
        kind: "batch",
        operations: [
          { kind: "setBoardLocked", boardId: s.sale, locked: false },
          { kind: "deleteList", listId: s.later, keepItems: true },
        ],
      }),
    ],
  ];

  it.each(refused)("refuses %s, which works once unlocked", (name, op) => {
    const s = setup();
    const before = s.history.state;
    let error: unknown;
    try {
      s.step(op(s));
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(OperationError);
    expect(error).toMatchObject({ code: "locked" });
    expect((error as Error).message).toContain("“Sale”");
    expect(s.history.state).toBe(before);
    if (name.startsWith("a batch")) return;
    s.step({ kind: "setBoardLocked", boardId: s.sale, locked: false });
    expect(s.history.do(op(s)).changed).toBe(true);
  });

  const allowed: [string, (s: Setup) => Operation][] = [
    [
      "deleteList on another Board, which keeps the Item of a Card there",
      (s) => ({ kind: "deleteList", listId: s.there, keepItems: true }),
    ],
    [
      "setBoardColor",
      (s) => ({ kind: "setBoardColor", boardId: s.sale, color: "red" }),
    ],
    [
      "setBoardCompact",
      (s) => ({ kind: "setBoardCompact", boardId: s.sale, compact: true }),
    ],
    [
      "setBoardSimple",
      (s) => ({ kind: "setBoardSimple", boardId: s.sale, simple: true }),
    ],
    [
      "setBoardShowPrices",
      (s) => ({
        kind: "setBoardShowPrices",
        boardId: s.sale,
        showPrices: false,
      }),
    ],
    [
      "setBoardFilter",
      (s) => ({
        kind: "setBoardFilter",
        boardId: s.sale,
        filter: { hasDemo: "include" },
      }),
    ],
    [
      "reorderBoards",
      (s) => ({ kind: "reorderBoards", boardId: s.sale, toIndex: 1 }),
    ],
    [
      "changes on another Board",
      (s) => ({ kind: "deleteCard", cardId: s.otherCard }),
    ],
    [
      "deleting an Item with no Card there",
      (s) => ({ kind: "deleteItem", itemId: s.celeste }),
    ],
    [
      "an edit of an Item with a Card there",
      (s) => ({ kind: "editItem", itemId: s.hades, userTags: ["fast"] }),
    ],
  ];

  it.each(allowed)("allows %s", (_name, op) => {
    const s = setup();
    expect(s.history.do(op(s)).changed).toBe(true);
    expect(s.history.state.boards[s.sale]?.locked).toBe(true);
  });

  it("lets a Card take its Item's text as its title when the Item gets a link elsewhere", () => {
    const s = setup();
    const override = (titleOverride: string): Operation => ({
      kind: "batch",
      operations: [
        { kind: "editCard", cardId: s.hadesCard, titleOverride },
        {
          kind: "editItem",
          itemId: s.hades,
          targetUrl: "https://store.example/hades",
        },
      ],
    });
    expect(() => s.step(override("Another"))).toThrow(OperationError);
    s.step(override("Hades"));
    const { cards, items } = s.history.state;
    expect(cardTitle(cards[s.hadesCard]!, items[s.hades]!)).toBe("Hades");
  });

  it("lets a Source go when its Cards stay, and refuses to delete them", () => {
    const s = setup();
    s.step({ kind: "setBoardLocked", boardId: s.sale, locked: false });
    const [source, item] = s.step({
      kind: "addSource",
      source: { kind: "fake", name: "Links", config: {} },
      rows: [{ targetUrl: "https://store.example/ori" }],
    }) as [Id, Id];
    s.step({ kind: "placeItem", itemId: item, listId: s.later, index: 0 });
    s.step({ kind: "setBoardLocked", boardId: s.sale, locked: true });
    // A refresh that no longer delivers the Item keeps its Card, so it is no change to the Board.
    s.step({ kind: "refreshSource", sourceId: source, rows: [] });
    s.history.undo();
    const remove = (keepCards: boolean) =>
      s.step({ kind: "deleteSource", sourceId: source, keepCards });
    expect(() => remove(false)).toThrow(OperationError);
    remove(true);
    expect(s.history.state.lists[s.later]?.cardIds).toHaveLength(1);
  });

  it("is unlocked by undo before an earlier change is taken back", () => {
    const s = setup();
    const locked = s.history.state;
    s.history.undo();
    expect(s.history.state.boards[s.sale]).not.toHaveProperty("locked");
    expect(s.history.state.cards[s.otherCard]).toBeDefined();
    s.history.undo();
    expect(s.history.state.cards[s.otherCard]).toBeUndefined();
    s.history.redo();
    s.history.redo();
    expect(s.history.state).toEqual(locked);
  });

  it("stays locked through a Backup", () => {
    const { state } = setup().history;
    expect(fromBackup(toBackup(state))).toEqual(state);
  });
});
