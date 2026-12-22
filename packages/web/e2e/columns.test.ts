import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { dragTo } from "./pointer.ts";

/**
 * User flows of C3: collapsible Lists, and stacked Lists sharing their Column's height (SPEC §7.6,
 * §7.12, §8.3). Each test restores a Backup of a Board "Games" whose first Column stacks the Lists
 * "Top", "Middle" and "Bottom", and whose second holds "Side" alone.
 */

const VIEWPORT = { width: 1200, height: 900 };

/** The Board, with `counts` Cards in Top, Middle, Bottom and Side; a Card's title is its List's and its number. */
function backup(counts: Record<string, number>): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("c3"), now: () => time++ };
  let state: State = emptyState();
  const run = (op: Operation): Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return [...result.createdIds];
  };
  const [boardId] = run({ kind: "createBoard", name: "Games" });
  const listIds: Record<string, Id> = {};
  for (const title of ["Top", "Middle", "Bottom", "Side"]) {
    const [listId] = run({ kind: "addList", boardId: boardId!, title });
    listIds[title] = listId!;
    const count = counts[title] ?? 0;
    if (count > 0)
      run({
        kind: "addItemsFromLines",
        listId: listId!,
        text: Array.from({ length: count }, (_, i) => `${title} ${i + 1}`).join(
          "\n",
        ),
      });
  }
  const top = state.boards[boardId!]!.columns[0]!.id;
  for (const [index, title] of ["Middle", "Bottom"].entries())
    run({
      kind: "moveList",
      listId: listIds[title]!,
      toColumnId: top,
      toIndex: index + 1,
    });
  return toBackup(state);
}

const mainMenu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

async function restore(page: Page, text: string): Promise<void> {
  await mainMenu(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "games.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
}

async function openGames(
  page: Page,
  counts: Record<string, number>,
): Promise<void> {
  await page.setViewportSize(VIEWPORT);
  // Any error the page reports, such as a ResizeObserver loop, which no handler of the app would show.
  await page.addInitScript(() => {
    const errors: string[] = [];
    (window as unknown as { pageErrors: string[] }).pageErrors = errors;
    window.addEventListener("error", (event) => errors.push(event.message));
  });
  await page.goto("/");
  await restore(page, backup(counts));
  await expect(list(page, "Bottom")).toBeVisible();
}

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cards = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card");
const toggle = (page: Page, title: string) =>
  list(page, title).getByRole("button", { name: /^(Collapse|Expand) list$/ });
const column = (page: Page) => page.locator(".column").first();
const pageErrors = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { pageErrors: string[] }).pageErrors,
  );

/** Clicks a List's header where it has no control: between the title's count and the total or menu. */
async function clickHeader(page: Page, title: string): Promise<void> {
  const header = list(page, title).locator("header");
  const count = (await header.locator(".count").boundingBox())!;
  const menu = (await header
    .getByRole("button", { name: `List menu: ${title}` })
    .boundingBox())!;
  await page.mouse.click(
    (count.x + count.width + menu.x) / 2,
    count.y + count.height / 2,
  );
}

/** The height each List of the first Column takes, and the Column's own, and whether the Column overflows. */
const heights = (page: Page) =>
  column(page).evaluate((node) => ({
    column: node.getBoundingClientRect().height,
    lists: [...node.querySelectorAll(":scope > section.list")].map(
      (section) => section.getBoundingClientRect().height,
    ),
    scrollers: [...node.querySelectorAll(".scroller")].map((scroller) => ({
      height: scroller.clientHeight,
      overflows: scroller.scrollHeight > scroller.clientHeight,
    })),
    overflows: node.scrollHeight > node.clientHeight + 1,
  }));

test("a List collapses and opens by a click on its header and by its toggle, and a reload keeps it", async ({
  page,
}) => {
  await openGames(page, { Top: 3, Middle: 3, Bottom: 3, Side: 2 });
  await expect(cards(page, "Top")).toHaveCount(3);

  await clickHeader(page, "Top");
  await expect(cards(page, "Top")).toHaveCount(0);
  await expect(toggle(page, "Top")).toHaveAccessibleName("Expand list");
  await expect(toggle(page, "Top")).toHaveAttribute("aria-expanded", "false");
  // The header still counts the Cards, and the add box goes with them.
  await expect(list(page, "Top").locator(".count")).toHaveText("(3)");
  await expect(
    page.getByRole("textbox", { name: "Add card to Top" }),
  ).toHaveCount(0);
  await clickHeader(page, "Top");
  await expect(cards(page, "Top")).toHaveCount(3);

  // The title still renames.
  await list(page, "Top")
    .getByRole("button", { name: "Top", exact: true })
    .click();
  await expect(page.getByRole("textbox", { name: "List title" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(cards(page, "Top")).toHaveCount(3);

  // By key: the toggle is a button.
  await toggle(page, "Middle").focus();
  await page.keyboard.press("Enter");
  await expect(cards(page, "Middle")).toHaveCount(0);
  await expect(toggle(page, "Middle")).toBeFocused();
  await expect(toggle(page, "Middle")).toHaveAccessibleName("Expand list");

  await page.reload();
  await expect(list(page, "Middle")).toBeVisible();
  await expect(cards(page, "Middle")).toHaveCount(0);
  await expect(cards(page, "Top")).toHaveCount(3);
  await toggle(page, "Middle").press("Space");
  await expect(cards(page, "Middle")).toHaveCount(3);
});

test("a Backup holds no collapsed List", async ({ page }) => {
  await openGames(page, { Top: 3 });
  await clickHeader(page, "Top");
  await expect(cards(page, "Top")).toHaveCount(0);
  const stored = await page.evaluate(() =>
    localStorage.getItem("sortpile.collapsedLists"),
  );
  expect(stored).not.toBeNull();
  const listId = (JSON.parse(stored!) as string[])[0]!;

  await mainMenu(page).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const text = await readFile(await (await pending).path(), "utf8");
  expect(text).toContain(listId);
  expect(text).not.toMatch(/collapsed/i);
});

test("stacked Lists that all fit take what they need, and the Column doesn't scroll", async ({
  page,
}) => {
  await openGames(page, { Top: 2, Middle: 1, Bottom: 3 });
  const { scrollers, overflows } = await heights(page);
  expect(overflows).toBe(false);
  expect(scrollers.map((s) => s.overflows)).toEqual([false, false, false]);
});

test("stacked Lists share the spare height equally, and each scrolls its own Cards", async ({
  page,
}) => {
  await openGames(page, { Top: 40, Middle: 40, Bottom: 2 });
  const { column: height, lists, scrollers, overflows } = await heights(page);
  expect(overflows).toBe(false);
  // Top and Middle need more than there is: they share what Bottom leaves, and scroll.
  expect(scrollers.map((s) => s.overflows)).toEqual([true, true, false]);
  expect(
    Math.abs(scrollers[0]!.height - scrollers[1]!.height),
  ).toBeLessThanOrEqual(1);
  const gaps = 2 * 10; // `--list-gap`
  expect(lists.reduce((sum, h) => sum + h, 0) + gaps).toBeLessThanOrEqual(
    height,
  );
  // Within a pixel or two of the Column's bottom: no height goes unused.
  expect(lists.reduce((sum, h) => sum + h, 0) + gaps).toBeGreaterThan(
    height - 4,
  );

  // A List shrinks with the window and grows back: measured on a resize.
  await page.setViewportSize({ width: VIEWPORT.width, height: 700 });
  await expect
    .poll(async () => (await heights(page)).scrollers[0]!.height)
    .toBeLessThan(scrollers[0]!.height);
  expect((await heights(page)).overflows).toBe(false);
});

test("when there is too little room, the lowest List shrinks to its header first, and opens again when there is room", async ({
  page,
}) => {
  await openGames(page, { Top: 40, Middle: 40, Bottom: 40 });
  await page.setViewportSize({ width: VIEWPORT.width, height: 420 });
  const bottom = list(page, "Bottom");
  await expect(bottom).toHaveClass(/shrunk/);
  await expect(list(page, "Top")).not.toHaveClass(/shrunk/);
  // Shown as a collapsed List, but not stored as one.
  await expect(toggle(page, "Bottom")).toHaveAccessibleName("Expand list");
  await expect(
    page.getByRole("textbox", { name: "Add card to Bottom" }),
  ).toBeHidden();
  expect(
    await page.evaluate(() => localStorage.getItem("sortpile.collapsedLists")),
  ).toBeNull();
  expect((await heights(page)).overflows).toBe(false);

  // Smaller still: Middle shrinks too; Top, last.
  await page.setViewportSize({ width: VIEWPORT.width, height: 300 });
  await expect(list(page, "Middle")).toHaveClass(/shrunk/);
  await expect(list(page, "Top")).not.toHaveClass(/shrunk/);

  // A click on a shrunk header opens it, and the others give way.
  await clickHeader(page, "Bottom");
  await expect(bottom).not.toHaveClass(/shrunk/);
  await expect(list(page, "Top")).toHaveClass(/shrunk/);

  await page.setViewportSize(VIEWPORT);
  await expect(list(page, "Top")).not.toHaveClass(/shrunk/);
  await expect(list(page, "Middle")).not.toHaveClass(/shrunk/);
  await expect(bottom).not.toHaveClass(/shrunk/);
});

test("a Placed row's click opens the collapsed List of its Card", async ({
  page,
}) => {
  await openGames(page, { Top: 3, Middle: 3, Bottom: 3 });
  await clickHeader(page, "Middle");
  await expect(cards(page, "Middle")).toHaveCount(0);

  const panel = page.getByRole("complementary", { name: "Piles" });
  await panel.getByLabel("Show placed").check();
  await panel.locator(".items > .item").filter({ hasText: "Middle 2" }).click();
  const found = cards(page, "Middle").filter({ hasText: "Middle 2" });
  await expect(found).toBeFocused();
  await expect(found).toBeInViewport();
  await expect(toggle(page, "Middle")).toHaveAccessibleName("Collapse list");
});

test("a Card dropped on a collapsed List's header goes to its end, and the List stays collapsed", async ({
  page,
}) => {
  await openGames(page, { Top: 2, Middle: 2, Side: 2 });
  await clickHeader(page, "Middle");
  await expect(cards(page, "Middle")).toHaveCount(0);

  await dragTo(
    page,
    cards(page, "Side").filter({ hasText: "Side 1" }),
    list(page, "Middle").locator("header"),
  );
  await expect(cards(page, "Side")).toHaveCount(1);
  await expect(cards(page, "Middle")).toHaveCount(0);
  await expect(list(page, "Middle").locator(".count")).toHaveText("(3)");

  await clickHeader(page, "Middle");
  await expect(cards(page, "Middle").locator(".title")).toHaveText([
    "Middle 1",
    "Middle 2",
    "Side 1",
  ]);
});

test("laying out a Column as Cards are added and the window resizes reports no error", async ({
  page,
}) => {
  await openGames(page, { Top: 2, Middle: 2, Bottom: 2 });
  const box = page.getByRole("textbox", { name: "Add card to Middle" });
  for (let i = 0; i < 6; i++) {
    await box.fill(`Added ${i}`);
    await box.press("Enter");
  }
  await expect(cards(page, "Middle")).toHaveCount(8);
  for (const height of [500, 320, 900]) {
    await page.setViewportSize({ width: VIEWPORT.width, height });
    await page.evaluate(
      () =>
        new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
    );
  }
  expect(await pageErrors(page)).toEqual([]);
});

test("a Placed row's click opens the shrunk List of its Card, and a drop on a shrunk header goes to its end", async ({
  page,
}) => {
  await openGames(page, { Top: 40, Middle: 40, Bottom: 40, Side: 2 });
  await page.setViewportSize({ width: VIEWPORT.width, height: 420 });
  const bottom = list(page, "Bottom");
  await expect(bottom).toHaveClass(/shrunk/);

  await dragTo(
    page,
    cards(page, "Side").filter({ hasText: "Side 1" }),
    bottom.locator("header"),
  );
  await expect(cards(page, "Side")).toHaveCount(1);
  await expect(bottom.locator(".count")).toHaveText("(41)");
  await expect(bottom).toHaveClass(/shrunk/);

  const panel = page.getByRole("complementary", { name: "Piles" });
  await panel.getByLabel("Show placed").check();
  await panel.locator(".items > .item").filter({ hasText: "Side 1" }).click();
  await expect(bottom).not.toHaveClass(/shrunk/);
  const found = cards(page, "Bottom").filter({ hasText: "Side 1" });
  await expect(found).toBeFocused();
  await expect(found).toBeInViewport();
  expect(await pageErrors(page)).toEqual([]);
});
