import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type State,
} from "@sortpile/core";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { COLUMN_SIDE_EDGE_PX } from "../src/drag/constants.ts";

/**
 * User flows of C4 and C5: stacking Lists by dragging their headers, and moving them from the List menu and with Alt+arrows
 * (SPEC §3.2, §7.5, §8.5). Each test restores a Backup of a Board "Games" with the Lists "A", "B" and "C",
 * each alone in its own Column.
 */

function backup(): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("c4"), now: () => time++ };
  let state: State = emptyState();
  const boardId = apply(state, { kind: "createBoard", name: "Games" }, ctx);
  state = boardId.state;
  const id = boardId.createdIds[0]!;
  for (const title of ["A", "B", "C"])
    state = apply(state, { kind: "addList", boardId: id, title }, ctx).state;
  return toBackup(state);
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "games.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup()),
  });
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
  await expect(list(page, "C")).toBeVisible();
}

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const columns = (page: Page) => page.locator(".column");
/** The Lists of each Column, as "A,B" strings. */
const layout = (page: Page) =>
  columns(page).evaluateAll((nodes) =>
    nodes.map((node) =>
      [...node.querySelectorAll("section.list")]
        .map((s) => s.getAttribute("aria-label"))
        .join(","),
    ),
  );
const nameOf = (page: Page, title: string) =>
  list(page, title).getByRole("button", { name: title, exact: true });

async function menuItem(page: Page, title: string, entry: string) {
  await list(page, title)
    .getByRole("button", { name: `List menu: ${title}` })
    .click();
  await page.getByRole("button", { name: entry, exact: true }).click();
}

/** Stacks a List at the bottom of another's Column by dragging its header there. */
async function stack(page: Page, title: string, onto: string) {
  await dragHeader(page, title, await below(list(page, onto)));
  await page.mouse.up();
}

test("a List stacks by dragging its header, moves and leaves a Column by its menu, each undone in one step", async ({
  page,
}) => {
  await open(page);
  expect(await layout(page)).toEqual(["A", "B", "C"]);

  await stack(page, "B", "A");
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  await stack(page, "C", "B");
  await expect.poll(() => layout(page)).toEqual(["A,B,C"]);

  await menuItem(page, "C", "Move up");
  expect(await layout(page)).toEqual(["A,C,B"]);
  await menuItem(page, "C", "Move down");
  expect(await layout(page)).toEqual(["A,B,C"]);

  await menuItem(page, "B", "Move to own column");
  expect(await layout(page)).toEqual(["A,C", "B"]);
  await expect(nameOf(page, "B")).toBeFocused();

  await stack(page, "A", "B");
  await expect.poll(() => layout(page)).toEqual(["C", "B,A"]);

  for (const expected of [
    ["A,C", "B"],
    ["A,B,C"],
    ["A,C,B"],
    ["A,B,C"],
    ["A,B", "C"],
    ["A", "B", "C"],
  ]) {
    await page.keyboard.press("Control+z");
    expect(await layout(page)).toEqual(expected);
  }
});

test("the List menu offers no stacking, and its entries line up left, even one that wraps", async ({
  page,
}) => {
  await open(page);
  await stack(page, "B", "A");
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  const trigger = list(page, "A").getByRole("button", {
    name: "List menu: A",
  });
  await trigger.click();
  const panel = page.locator(
    `[id="${await trigger.getAttribute("aria-controls")}"]`,
  );
  const entries = panel.getByRole("button");
  await expect(entries).toHaveText([
    "Move down",
    "Move to own column",
    "Colour…",
    "Delete list…",
  ]);

  // Narrow the panel so that the longest entry wraps, then check where each of its lines starts.
  await panel.evaluate((node) => {
    node.style.minWidth = "0";
    node.style.maxWidth = "7em";
  });
  const lines = await entries
    .filter({ hasText: "Move to own column" })
    .evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const content =
        button.getBoundingClientRect().left +
        parseFloat(getComputedStyle(button).borderLeftWidth) +
        parseFloat(getComputedStyle(button).paddingLeft);
      const tops = new Set<number>();
      const offsets: number[] = [];
      for (const rect of range.getClientRects()) {
        if (rect.width === 0 || tops.has(Math.round(rect.top))) continue;
        tops.add(Math.round(rect.top));
        offsets.push(Math.round(rect.left - content));
      }
      return offsets;
    });
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.every((offset) => Math.abs(offset) <= 1)).toBe(true);
  for (const entry of await entries.all())
    expect(
      await entry.evaluate((button) => getComputedStyle(button).textAlign),
    ).toBe("start");
});

test("Alt+arrows in a List's header move it within its Column and out of it", async ({
  page,
}) => {
  await open(page);
  await stack(page, "B", "A");
  await stack(page, "C", "B");
  await expect.poll(() => layout(page)).toEqual(["A,B,C"]);

  await nameOf(page, "C").focus();
  await page.keyboard.press("Alt+ArrowUp");
  expect(await layout(page)).toEqual(["A,C,B"]);
  await expect(nameOf(page, "C")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  expect(await layout(page)).toEqual(["C,A,B"]);
  await page.keyboard.press("Alt+ArrowDown");
  expect(await layout(page)).toEqual(["A,C,B"]);

  // Out to the right: a new Column right after.
  await page.keyboard.press("Alt+ArrowRight");
  expect(await layout(page)).toEqual(["A,B", "C"]);
  await expect(nameOf(page, "C")).toBeFocused();
  // Alone, it moves one place; at the edge, nothing happens.
  await page.keyboard.press("Alt+ArrowRight");
  expect(await layout(page)).toEqual(["A,B", "C"]);
  await page.keyboard.press("Alt+ArrowLeft");
  expect(await layout(page)).toEqual(["C", "A,B"]);

  // Out to the left from a stack.
  await nameOf(page, "B").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  expect(await layout(page)).toEqual(["C", "B", "A"]);

  await page.keyboard.press("Control+z");
  expect(await layout(page)).toEqual(["C", "A,B"]);
  await page.keyboard.press("Control+z");
  expect(await layout(page)).toEqual(["A,B", "C"]);
});

// Dragging a List's header (C5, §8.5).

const header = (page: Page, title: string) =>
  list(page, title).locator("header");
const ghost = (page: Page) => page.locator(".drag-ghost");
const indicator = (page: Page) => page.locator(".drag-indicator");
const columnOf = (page: Page, title: string) =>
  columns(page).filter({ has: list(page, title) });

/** How often the Lists have re-rendered, from the app's development-only counter. */
const listRenders = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __sortpileRenders?: Record<string, number> })
        .__sortpileRenders?.["list"] ?? 0,
  );

/** Where to point: in a List's upper or lower quarter, mid-width; or just inside its Column's side. */
async function above(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 4 };
}
async function below(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + (box.height * 3) / 4 };
}
async function side(column: Locator, which: "left" | "right") {
  const box = (await column.boundingBox())!;
  const inset = COLUMN_SIDE_EDGE_PX / 4;
  return {
    x: which === "left" ? box.x + inset : box.x + box.width - inset,
    y: box.y + 20,
  };
}

/** Presses on a List's header and moves, in small steps, to a point, keeping the button down. */
async function dragHeader(
  page: Page,
  title: string,
  to: { x: number; y: number },
) {
  const from = (await header(page, title).boundingBox())!;
  const x = from.x + 12;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 10, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
}

/** The indicator runs across a Column (wider than tall) or between Columns (taller than wide). */
async function indicatorRuns(page: Page): Promise<"across" | "between"> {
  const box = (await indicator(page).boundingBox())!;
  return box.width > box.height ? "across" : "between";
}

test("a List's header drags it above or below a List in any Column, or between Columns", async ({
  page,
}) => {
  await open(page);

  // Into A's Column, above A: the indicator runs across the Column.
  await dragHeader(page, "B", await above(list(page, "A")));
  await expect(indicator(page)).toBeVisible();
  expect(await indicatorRuns(page)).toBe("across");
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["B,A", "C"]);
  await expect(ghost(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(() => layout(page)).toEqual(["A", "B", "C"]);

  // Below A.
  await dragHeader(page, "B", await below(list(page, "A")));
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  // C between A and B: in B's upper part.
  await dragHeader(page, "C", await above(list(page, "B")));
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["A,C,B"]);

  // Out of the stack, to the right of its Column: the indicator runs between Columns.
  await dragHeader(page, "C", await side(columnOf(page, "A"), "right"));
  expect(await indicatorRuns(page)).toBe("between");
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  // B out to the left of its Column.
  await dragHeader(page, "B", await side(columnOf(page, "A"), "left"));
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["B", "A", "C"]);

  // And back: C below B, in B's Column.
  await dragHeader(page, "C", await below(list(page, "B")));
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["B,C", "A"]);

  // Each drop undoes in one step.
  for (const expected of [
    ["B", "A", "C"],
    ["A,B", "C"],
    ["A,C,B"],
    ["A,B", "C"],
  ]) {
    await page.keyboard.press("Control+z");
    await expect.poll(() => layout(page)).toEqual(expected);
  }
});

test("a List drag re-renders no List, Esc cancels it, and a drop where it was changes nothing", async ({
  page,
}) => {
  await open(page);
  await stack(page, "B", "A");
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  const renders = await listRenders(page);
  await dragHeader(page, "C", await above(list(page, "A")));
  await expect(ghost(page)).toBeVisible();
  await expect(indicator(page)).toBeVisible();
  const { x, y } = await side(columnOf(page, "A"), "left");
  await page.mouse.move(x, y, { steps: 12 });
  expect(await indicatorRuns(page)).toBe("between");
  expect(await listRenders(page)).toBe(renders);
  await page.keyboard.press("Escape");
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  // Where it is already: below A, and on its own Column.
  await dragHeader(page, "B", await below(list(page, "A")));
  await page.mouse.up();
  await dragHeader(page, "C", await above(list(page, "C")));
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);
  // Nothing to undo but the stacking.
  await page.keyboard.press("Control+z");
  await expect.poll(() => layout(page)).toEqual(["A", "B", "C"]);
});

test("a List dropped after the last Column becomes the last Column", async ({
  page,
}) => {
  await open(page);
  await stack(page, "B", "A");
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);

  const last = (await columnOf(page, "C").boundingBox())!;
  const board = (await page.locator(".board").boundingBox())!;
  const x = last.x + last.width + COLUMN_SIDE_EDGE_PX * 2;
  expect(x).toBeLessThan(board.x + board.width);
  await dragHeader(page, "A", { x, y: last.y + 40 });
  expect(await indicatorRuns(page)).toBe("between");
  await page.mouse.up();
  await expect.poll(() => layout(page)).toEqual(["B", "C", "A"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => layout(page)).toEqual(["A,B", "C"]);
});

test("a List dropped over the Piles panel, where a Column is scrolled out of view, changes nothing", async ({
  page,
}) => {
  await open(page);
  await page.setViewportSize({ width: 1000, height: 900 });
  const board = page.locator(".board");
  await board.evaluate((node) => (node.scrollLeft = 200));
  // A point over the Piles panel that A's Column, scrolled under it, would cover.
  const boardBox = (await board.boundingBox())!;
  const a = (await columnOf(page, "A").boundingBox())!;
  const x = a.x + COLUMN_SIDE_EDGE_PX + 10;
  expect(x).toBeGreaterThan(0);
  expect(x).toBeLessThan(boardBox.x - 5);

  // Straight there, so that the pointer never rests by the Board's edge, which would scroll it.
  const scrolled = await board.evaluate((node) => node.scrollLeft);
  const from = (await header(page, "B").boundingBox())!;
  await page.mouse.move(from.x + 12, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 22, from.y + from.height / 2 + 10, {
    steps: 4,
  });
  await page.mouse.move(x, a.y + 40);
  await expect(ghost(page)).toBeVisible();
  expect(await board.evaluate((node) => node.scrollLeft)).toBe(scrolled);
  await expect(indicator(page)).toBeHidden();
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  expect(await layout(page)).toEqual(["A", "B", "C"]);
});
