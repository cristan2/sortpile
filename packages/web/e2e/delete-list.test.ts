import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B24: "Delete list…" asks what becomes of the List's Cards (SPEC §3.2). Each test starts on a
 * Board with the Lists "Next" (Alpha, Bravo) and "Later" (empty), and My pile open.
 */

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page) =>
  list(page, "Next").locator(".cards > .card .title");
const rowTitles = (page: Page) =>
  page
    .getByRole("complementary", { name: "Piles" })
    .locator(".items > .item .title");
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Delete “Next”" });

async function deleteList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: `List menu: ${title}` }).click();
  await page.getByRole("button", { name: "Delete list…" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  for (const title of ["Next", "Later"]) {
    await field.fill(title);
    await field.press("Enter");
  }
  await field.press("Escape");
  const box = page.getByRole("textbox", { name: "Add card to Next" });
  await box.fill("Alpha\nBravo");
  await box.press("Enter");
  await expect(cardTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(rowTitles(page)).toHaveCount(0);
});

test("the Cards go back to their Piles, and one undo brings the List back", async ({
  page,
}) => {
  await deleteList(page, "Next");
  await dialog(page).getByRole("button", { name: "Move to Piles" }).click();
  await expect(list(page, "Next")).toHaveCount(0);
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(
    list(page, "Later").getByRole("button", { name: "Later", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(cardTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(rowTitles(page)).toHaveCount(0);
});

test("the Items are deleted with the List, and one undo brings all back", async ({
  page,
}) => {
  await deleteList(page, "Next");
  await expect(dialog(page)).not.toContainText("in other Lists");
  await dialog(page).getByRole("button", { name: "Delete Items" }).click();
  await expect(list(page, "Next")).toHaveCount(0);
  await expect(
    list(page, "Later").getByRole("button", { name: "Later", exact: true }),
  ).toBeFocused();
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(rowTitles(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(cardTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
});

test("Cancel, which has the focus, and Esc change nothing", async ({
  page,
}) => {
  await deleteList(page, "Next");
  await expect(
    dialog(page).getByRole("button", { name: "Cancel" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await deleteList(page, "Next");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(cardTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(
    page.getByRole("button", { name: "List menu: Next" }),
  ).toBeFocused();
});

test("the buttons are on one row, each on one line, also on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await deleteList(page, "Next");
  await expect(dialog(page)).toContainText("Its 2 Cards can go back");
  const buttons = dialog(page).getByRole("button");
  await expect(buttons).toHaveText(["Cancel", "Move to Piles", "Delete Items"]);
  const places = await buttons.evaluateAll((nodes) =>
    nodes.map((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      const lines = new Set([...text.getClientRects()].map((r) => r.top));
      return { top: node.getBoundingClientRect().top, lines: lines.size };
    }),
  );
  expect(new Set(places.map((place) => place.top)).size).toBe(1);
  expect(places.map((place) => place.lines)).toEqual([1, 1, 1]);
});

test("names a single Card and its Item as one", async ({ page }) => {
  const box = page.getByRole("textbox", { name: "Add card to Later" });
  await box.fill("Charlie");
  await box.press("Enter");
  await deleteList(page, "Later");
  const asked = page.getByRole("dialog", { name: "Delete “Later”" });
  await expect(asked).toContainText("Its Card can go back to its Pile");
  await expect(asked.getByRole("button")).toHaveText([
    "Cancel",
    "Move to Pile",
    "Delete Item",
  ]);
});

test("says how many of the Cards the search hides, and takes them too", async ({
  page,
}) => {
  await page.getByRole("searchbox", { name: "Search cards" }).fill("Alph");
  await expect(cardTitles(page)).toHaveText(["Alpha"]);
  await deleteList(page, "Next");
  await expect(dialog(page)).toContainText("1 Card hidden by the search");
  await expect(
    dialog(page).getByRole("button", { name: "Delete Items" }),
  ).toBeVisible();
});

test("an empty List goes with no question", async ({ page }) => {
  await deleteList(page, "Later");
  await expect(list(page, "Later")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    list(page, "Next").getByRole("button", { name: "Next", exact: true }),
  ).toBeFocused();
});
