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
});
