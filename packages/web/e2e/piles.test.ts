import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";

/**
 * User flows of B6: the Piles panel and My pile (SPEC §4.6, §7.2, §8.4). Each test starts with a Board
 * with the Lists "One" and "Two", and Alpha and Bravo in My pile.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const header = (page: Page) =>
  panel(page).getByRole("button", { name: /^My pile/ });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add to My pile" });
/** The rows, without the drag ghost, which is a copy outside the panel. */
const rows = (page: Page) => panel(page).locator(".items > .item");
const rowTitles = (page: Page) => rows(page).locator(".title");
const row = (page: Page, title: string) =>
  rows(page).filter({ hasText: title });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const dropOnto = (page: Page, item: string, listTitle: string) =>
  dragTo(page, row(page, item), list(page, listTitle).getByRole("textbox"));
const showPlaced = (page: Page) =>
  page.getByRole("checkbox", { name: "Show placed" });

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

async function deleteItem(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: `Item menu: ${title}` }).click();
  await page.getByRole("button", { name: "Delete item" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
  await addList(page, "One");
  await addList(page, "Two");
  for (const title of ["Alpha", "Bravo"]) {
    await addBox(page).fill(title);
    await addBox(page).press("Enter");
  }
  await addBox(page).blur();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
});

test("adds Items with no Card; a placed one leaves the panel and comes back when its Card goes", async ({
  page,
}) => {
  await expect(page.locator(".card")).toHaveCount(0);
  await expect(header(page)).toContainText("2 items · 2 unplaced");

  await dropOnto(page, "Alpha", "One");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
  await expect(header(page)).toContainText("2 items · 1 unplaced");

  await list(page, "One").getByRole("button", { name: "Delete card" }).click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(header(page)).toContainText("2 items · 2 unplaced");
});

test("shows placed Items dimmed on demand, and dropping one moves its Card", async ({
  page,
}) => {
  await dropOnto(page, "Alpha", "One");
  await expect(rowTitles(page)).toHaveText(["Bravo"]);

  await showPlaced(page).check();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(row(page, "Alpha")).toHaveClass(/placed/);
  await expect(row(page, "Bravo")).not.toHaveClass(/placed/);

  await dropOnto(page, "Alpha", "Two");
  await expect(cardTitles(page, "One")).toHaveText([]);
  await expect(cardTitles(page, "Two")).toHaveText(["Alpha"]);

  await showPlaced(page).uncheck();
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
});

test("deletes an Item, asking first when it has Cards, and undoes it", async ({
  page,
}) => {
  await deleteItem(page, "Bravo");
  await expect(rowTitles(page)).toHaveText(["Alpha"]);

  await dropOnto(page, "Alpha", "One");
  await showPlaced(page).check();
  await deleteItem(page, "Alpha");
  await expect(panel(page)).toContainText("Also removes 1 Card");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);

  await deleteItem(page, "Alpha");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText([]);

  await page.keyboard.press("Control+z");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
});

test("collapses the panel, and a reload keeps it collapsed and the order of a paste", async ({
  page,
}) => {
  await addBox(page).fill("Charlie\nDelta\nEcho");
  await addBox(page).press("Enter");
  const all = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
  await expect(rowTitles(page)).toHaveText(all);

  await showPlaced(page).check();
  await page.getByRole("button", { name: "Hide piles" }).click();
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Show piles" }).click();
  // Off by default (§7.2).
  await expect(showPlaced(page)).not.toBeChecked();
  await expect(rowTitles(page)).toHaveText(all);
});
