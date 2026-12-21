import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type State,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of C4: stacking Lists from the List menu and with Alt+arrows (SPEC §3.2, §7.5). Each test
 * restores a Backup of a Board "Games" with the Lists "A", "B" and "C", each alone in its own Column.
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

test("a List stacks, moves and leaves a Column by its menu, each undone in one step", async ({
  page,
}) => {
  await open(page);
  expect(await layout(page)).toEqual(["A", "B", "C"]);

  await menuItem(page, "B", "Stack into column on the left");
  expect(await layout(page)).toEqual(["A,B", "C"]);
  await expect(nameOf(page, "B")).toBeFocused();

  await menuItem(page, "C", "Stack into column on the left");
  expect(await layout(page)).toEqual(["A,B,C"]);

  await menuItem(page, "C", "Move up");
  expect(await layout(page)).toEqual(["A,C,B"]);
  await menuItem(page, "C", "Move down");
  expect(await layout(page)).toEqual(["A,B,C"]);

  await menuItem(page, "B", "Move to own column");
  expect(await layout(page)).toEqual(["A,C", "B"]);
  await expect(nameOf(page, "B")).toBeFocused();

  await menuItem(page, "A", "Stack into column on the right");
  expect(await layout(page)).toEqual(["C", "B,A"]);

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

test("Alt+arrows in a List's header move it within its Column and out of it", async ({
  page,
}) => {
  await open(page);
  await menuItem(page, "B", "Stack into column on the left");
  await menuItem(page, "C", "Stack into column on the left");
  expect(await layout(page)).toEqual(["A,B,C"]);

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
