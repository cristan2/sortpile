import { describe, expect, it } from "vitest";
import { sequentialIds } from "../model/ids.ts";
import { emptyState, type State } from "../model/state.ts";
import { apply } from "../ops/apply.ts";
import type { Operation } from "../ops/operation.ts";
import { exportMarkdown, exportText } from "./export.ts";

const ctx = { newId: sequentialIds(), now: () => 1 };

function board(): { state: State; boardId: string } {
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const boardId = run({ kind: "createBoard", name: "Games" })[0]!;
  const next = run({ kind: "addList", boardId, title: "Next" })[0]!;
  run({ kind: "addList", boardId, title: "Never" });
  const ids = run({
    kind: "addItemsFromLines",
    text: [
      "buy a controller",
      "https://example.com/hades",
      "https://example.com/wiki/Doom_(2016)",
      "https://example.com/celeste",
    ].join("\n"),
    listId: next,
  });
  const cards = ids.slice(4);
  run({ kind: "editCard", cardId: cards[0]!, note: "the blue one" });
  run({
    kind: "editCard",
    cardId: cards[2]!,
    titleOverride: "Doom [reboot]",
    note: "first line\nsecond line",
  });
  const celeste = ids[3]!;
  state = {
    ...state,
    items: {
      ...state.items,
      [celeste]: {
        ...state.items[celeste]!,
        preview: { title: "Celeste", site: "Example", fetchedAt: 1 },
      },
    },
  };
  return { state, boardId };
}

describe("Export", () => {
  it("writes a Board as markdown", () => {
    const { state, boardId } = board();
    expect(exportMarkdown(state, boardId)).toMatchInlineSnapshot(`
      "# Games

      ## Next

      - buy a controller — the blue one
      - [https://example.com/hades](https://example.com/hades)
      - [Doom \\[reboot\\]](https://example.com/wiki/Doom_%282016%29) — first line
        second line
      - [Celeste](https://example.com/celeste)

      ## Never
      "
    `);
  });

  it("keeps the user's text from being read as markdown", () => {
    let state = emptyState();
    const run = (op: Operation) => {
      const result = apply(state, op, ctx);
      state = result.state;
      return result.createdIds;
    };
    const boardId = run({ kind: "createBoard", name: "*Games*" })[0]!;
    const list = run({ kind: "addList", boardId, title: "[Next]" })[0]!;
    const ids = run({
      kind: "addItemsFromLines",
      text: [
        "[x](http://evil)",
        "*bold* _it_ snake_case",
        "# h",
        "1. one",
        "https://example.com/<a b>",
      ].join("\n"),
      listId: list,
    });
    run({
      kind: "editCard",
      cardId: ids[5]!,
      note: "<b>\n- item\n    + code\nhttps://example.com/a_b",
    });
    expect(exportMarkdown(state, boardId)).toMatchInlineSnapshot(`
      "# \\*Games\\*

      ## \\[Next\\]

      - \\[x\\](http://evil) — \\<b\\>
        \\- item
        \\+ code
        https://example.com/a_b
      - \\*bold\\* \\_it\\_ snake_case
      - \\# h
      - 1\\. one
      - [https://example.com/\\<a b\\>](https://example.com/%3Ca%20b%3E)
      "
    `);
  });

  it("writes a Board as text", () => {
    const { state, boardId } = board();
    expect(exportText(state, boardId)).toMatchInlineSnapshot(`
      "Games

      Next

      - buy a controller — the blue one
      - https://example.com/hades
      - Doom [reboot] (https://example.com/wiki/Doom_(2016)) — first line
        second line
      - Celeste (https://example.com/celeste)

      Never
      "
    `);
  });

  it("lists the Lists in reading order, Column by Column, top to bottom", () => {
    const made = board();
    const { boardId } = made;
    let { state } = made;
    const run = (op: Operation) => {
      const result = apply(state, op, ctx);
      state = result.state;
      return result.createdIds;
    };
    const [later] = run({ kind: "addList", boardId, title: "Later" });
    const first = state.boards[boardId]!.columns[0]!;
    // Next | Never | Later becomes Never | Later over Next.
    run({ kind: "moveColumn", columnId: first.id, toIndex: 2 });
    run({ kind: "moveList", listId: later!, toColumnId: first.id, toIndex: 0 });
    const titles = exportMarkdown(state, boardId)
      .split("\n")
      .filter((line) => line.startsWith("## "));
    expect(titles).toEqual(["## Never", "## Later", "## Next"]);
  });

  it("strikes a Checked Card through in markdown and ticks it in text", () => {
    const { state, boardId } = board();
    const cardIds =
      state.lists[state.boards[boardId]!.columns[0]!.listIds[0]!]!.cardIds;
    let checked = state;
    for (const cardId of [cardIds[1]!, cardIds[2]!]) {
      checked = apply(
        checked,
        { kind: "editCard", cardId, checked: true },
        ctx,
      ).state;
    }
    const lines = exportMarkdown(checked, boardId).split("\n");
    expect(lines).toContain(
      "- ~~[https://example.com/hades](https://example.com/hades)~~",
    );
    expect(lines).toContain(
      "- ~~[Doom \\[reboot\\]](https://example.com/wiki/Doom_%282016%29) — first line~~",
    );
    expect(lines).toContain("  ~~second line~~");
    expect(exportText(checked, boardId)).toContain(
      "- ✓ https://example.com/hades\n",
    );
  });
});
