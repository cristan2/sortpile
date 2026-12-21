import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of T5: Sources and their Piles (SPEC §4), with the development-only `fake` Source kind,
 * whose rows are the lines of its Rows field. Each test starts with a Board with the List "One" and a
 * fake Source "Wishlist" delivering Alpha, Bravo and Charlie.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileSection = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
/** The rows of the open Pile, without the drag ghost. */
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const row = (page: Page, title: string) =>
  panel(page).locator(".items > .item").filter({ hasText: title });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const rowsField = (page: Page) =>
  page.getByRole("dialog").getByRole("textbox", { name: "Rows" });

async function pileCommand(page: Page, pile: string, command: string) {
  await page.getByRole("button", { name: `Pile menu: ${pile}` }).click();
  await page.getByRole("button", { name: command }).click();
}

/** Changes a fake Source's rows in its settings. */
async function setRows(page: Page, pile: string, rows: string): Promise<void> {
  await pileCommand(page, pile, "Settings…");
  await rowsField(page).fill(rows);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("One");
  await field.press("Enter");
  await field.press("Escape");

  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await rowsField(page).fill("Alpha\nBravo\nCharlie");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pileHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("refreshing keeps an Item with a Card as an Orphan in Everything else, and undo takes the refresh back", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Alpha"),
    list(page, "One").getByRole("textbox"),
  );
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(pileSection(page, "Wishlist")).toContainText("Refreshed ");

  await setRows(page, "Wishlist", "Charlie\nDelta");
  await page.getByRole("button", { name: "Refresh Wishlist" }).click();
  await expect(rowTitles(page)).toHaveText(["Charlie", "Delta"]);
  await expect(pileHeader(page, "Wishlist")).toContainText(
    "2 items · 2 unplaced",
  );
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);

  await pileHeader(page, "Everything else").click();
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(rowTitles(page)).toHaveText(["Alpha"]);

  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText([]);
  await pileHeader(page, "Wishlist").click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("a failed refresh shows its error on the Pile and keeps the Pile", async ({
  page,
}) => {
  await setRows(page, "Wishlist", "Alpha\n!fail The wishlist is private.");
  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect(pileSection(page, "Wishlist").getByRole("alert")).toHaveText(
    "⚠ The wishlist is private.",
  );
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);

  await setRows(page, "Wishlist", "Alpha");
  await page.getByRole("button", { name: "Refresh Wishlist" }).click();
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
  await expect(pileSection(page, "Wishlist").getByRole("alert")).toHaveCount(0);
});

test("renames a Source, and deleting it with Keep Cards leaves its placed Items in Everything else", async ({
  page,
}) => {
  await pileCommand(page, "Wishlist", "Rename");
  const nameField = page.getByRole("textbox", { name: "Source name" });
  await nameField.fill("Steam");
  await nameField.press("Enter");
  await expect(pileHeader(page, "Steam")).toBeVisible();

  await dragTo(
    page,
    row(page, "Bravo"),
    list(page, "One").getByRole("textbox"),
  );
  await expect(cardTitles(page, "One")).toHaveText(["Bravo"]);

  await pileCommand(page, "Steam", "Delete source…");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Delete its 1 Card from your Boards too?");
  await dialog.getByRole("button", { name: "Keep Cards" }).click();
  await expect(pileHeader(page, "Steam")).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText(["Bravo"]);
  await expect(pileHeader(page, "Everything else")).toContainText(
    "1 item · 0 unplaced",
  );
});

test("deleting a Source with Delete Cards removes its Cards too", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Bravo"),
    list(page, "One").getByRole("textbox"),
  );
  await pileCommand(page, "Wishlist", "Delete source…");
  await page.getByRole("button", { name: "Delete Cards" }).click();
  await expect(pileHeader(page, "Wishlist")).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText([]);
  await expect(pileHeader(page, "Everything else")).toContainText("0 items");
});

test("a refresh that delivers an Orphan again takes it back from Everything else", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Alpha"),
    list(page, "One").getByRole("textbox"),
  );
  await setRows(page, "Wishlist", "Bravo");
  await page.getByRole("button", { name: "Refresh Wishlist" }).click();
  // A closed Pile shows only its count (F15): open it to read "N items".
  await pileHeader(page, "Everything else").click();
  await expect(pileHeader(page, "Everything else")).toContainText("1 item");
  await pileHeader(page, "Wishlist").click();
  await setRows(page, "Wishlist", "Alpha\nBravo");
  await page.getByRole("button", { name: "Refresh Wishlist" }).click();
  await expect(pileHeader(page, "Wishlist")).toContainText(
    "2 items · 1 unplaced",
  );
  await pileHeader(page, "Everything else").click();
  await expect(pileHeader(page, "Everything else")).toContainText("0 items");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
});
