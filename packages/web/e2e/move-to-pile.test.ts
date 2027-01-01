import { expect, test, type Page } from "@playwright/test";
import { dragTo, moveTo, startDrag, touch } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B22: moving an Item from one Own pile to another (SPEC §4.9, §7.5, §8.3). Each test starts on
 * the Board "Reading" with a List "Next", the Own piles "Articles" and "Games", and Alpha, Bravo and Charlie
 * in My pile, which is open.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  pile(page, name).locator("button.header");
const rows = (page: Page) => panel(page).locator(".items > .item");
const row = (page: Page, title: string) =>
  rows(page).filter({ hasText: title });
const rowTitles = (page: Page) => rows(page).locator(".title");
const cardTitles = (page: Page) =>
  page
    .getByRole("region", { name: "Next", exact: true })
    .locator(".cards > .card .title");
const popup = (page: Page) =>
  page.getByRole("menu", { name: "Move to which pile?" });
const outline = (page: Page) => page.locator(".drag-indicator.around");

async function makePile(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("button", { name: "+ New pile" }).click();
  const field = page.getByRole("textbox", { name: "New pile name" });
  await field.fill(name);
  await field.press("Enter");
  await expect(pileHeader(page, name)).toHaveAttribute("aria-expanded", "true");
}

async function showPlaced(page: Page): Promise<void> {
  await page.getByRole("checkbox", { name: "Show placed" }).check();
}

/** Puts a row on "Next" with the keyboard, which leaves it Placed. */
async function place(page: Page, title: string): Promise<void> {
  await row(page, title).focus();
  await page.keyboard.press("ArrowRight");
  await expect(cardTitles(page)).toContainText([title]);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const box = page.getByRole("textbox", { name: "Add to My pile" });
  await box.fill("Alpha\nBravo\nCharlie");
  await box.press("Enter");
  await makePile(page, "Articles");
  await makePile(page, "Games");
  await pileHeader(page, "My pile").click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("a row dragged onto another Own pile's name moves there, and undo takes it back", async ({
  page,
}) => {
  await startDrag(page, row(page, "Bravo"));
  await moveTo(page, pileHeader(page, "My pile"));
  await expect(outline(page)).toHaveCount(0);
  await moveTo(page, pileHeader(page, "Articles"));
  await expect(outline(page)).toBeVisible();
  await page.mouse.up();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Charlie"]);
  await expect(pileHeader(page, "Articles")).toContainText("(1)");
  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
  await expect(pileHeader(page, "Articles")).toContainText("(0)");
});

test("P asks which Pile, from the keyboard alone, and the next row takes the focus", async ({
  page,
}) => {
  await row(page, "Alpha").focus();
  await page.keyboard.press("p");
  await expect(popup(page).getByRole("menuitem")).toHaveText([
    /Articles/,
    /Games/,
  ]);
  await page.keyboard.press("Escape");
  await expect(row(page, "Alpha")).toBeFocused();
  await page.keyboard.press("p");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(rowTitles(page)).toHaveText(["Bravo", "Charlie"]);
  await expect(row(page, "Bravo")).toBeFocused();
  await expect(pileHeader(page, "Games")).toContainText("(1)");
  await page.keyboard.press("p");
  await page.keyboard.press("1");
  await expect(pileHeader(page, "Articles")).toContainText("(1)");
  await expect(row(page, "Charlie")).toBeFocused();
});

test("a Placed Item moves with its Card where it is, also on a locked Board", async ({
  page,
}) => {
  await place(page, "Alpha");
  await showPlaced(page);
  await page.getByRole("button", { name: "Lock board" }).click();
  await row(page, "Alpha").focus();
  await page.keyboard.press("p");
  await page.keyboard.press("1");
  await expect(rowTitles(page)).toHaveText(["Bravo", "Charlie"]);
  await expect(cardTitles(page)).toHaveText(["Alpha"]);
  await pileHeader(page, "Articles").click();
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
});

test("the Card editor moves the Item with its other changes, as one step", async ({
  page,
}) => {
  await place(page, "Alpha");
  await page.locator(".card", { hasText: "Alpha" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  const select = dialog.getByRole("combobox", { name: "Pile", exact: true });
  await expect(select.locator("option")).toHaveText([
    "My pile",
    "Articles",
    "Games",
  ]);
  await select.selectOption("Games");
  await dialog.getByRole("textbox", { name: "Note" }).fill("Soon");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(pileHeader(page, "Games")).toContainText("(1)");
  await expect(cardTitles(page)).toHaveText(["Alpha"]);
  await page.keyboard.press("Control+z");
  await expect(pileHeader(page, "Games")).toContainText("(0)");
  await expect(page.locator(".card")).not.toContainText("Soon");
});

test("moves from the results of the search of all Piles, by a drag and by P", async ({
  page,
}) => {
  await row(page, "Bravo").focus();
  await page.keyboard.press("p");
  await page.keyboard.press("1");
  await expect(pileHeader(page, "Articles")).toContainText("(1)");
  await panel(page)
    .getByRole("searchbox", { name: "Search all piles" })
    .fill("a");
  const results = page.getByRole("region", { name: "Search results" });
  const found = (name: string) =>
    results.getByRole("region", { name: `Found in ${name}` });
  const foundRow = (title: string) =>
    results.locator(".item", { hasText: title });
  await expect(found("Articles").locator(".item")).toHaveCount(1);
  await dragTo(
    page,
    foundRow("Alpha"),
    found("Articles").locator(".header-row"),
  );
  await expect(found("Articles").locator(".item .title")).toHaveText([
    "Alpha",
    "Bravo",
  ]);
  await foundRow("Bravo").focus();
  await page.keyboard.press("p");
  // My pile, Articles' first other.
  await page.keyboard.press("1");
  await expect(found("My pile").locator(".item .title")).toHaveText([
    "Bravo",
    "Charlie",
  ]);
});

test("an undo while the popup asks cancels it", async ({ page }) => {
  await row(page, "Alpha").focus();
  await page.keyboard.press("p");
  await page.keyboard.press("1");
  await pileHeader(page, "Articles").click();
  await row(page, "Alpha").focus();
  await page.keyboard.press("p");
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(popup(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  await expect(pileHeader(page, "My pile")).toContainText("(3)");
});

test("a Source's Pile takes no row and gives none away", async ({ page }) => {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill("Doom");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(rowTitles(page)).toHaveText(["Doom"]);
  await row(page, "Doom").focus();
  await page.keyboard.press("p");
  await expect(popup(page)).toHaveCount(0);
  await startDrag(page, row(page, "Doom"));
  await moveTo(page, pileHeader(page, "Articles"));
  await expect(outline(page)).toHaveCount(0);
  await page.mouse.up();

  await pileHeader(page, "My pile").click();
  await startDrag(page, row(page, "Bravo"));
  await moveTo(page, pileHeader(page, "Wishlist"));
  await expect(outline(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("with My pile alone there is nowhere to move", async ({ page }) => {
  for (const name of ["Articles", "Games"]) {
    await pileHeader(page, name).click();
    await panel(page)
      .getByRole("button", { name: `Pile menu: ${name}` })
      .click();
    await panel(page).getByRole("button", { name: "Delete pile…" }).click();
  }
  await row(page, "Alpha").focus();
  await page.keyboard.press("p");
  await expect(popup(page)).toHaveCount(0);
  await expect(row(page, "Alpha")).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a finger drags a row onto another Pile", async ({ page }) => {
    const finger = await touch(page);
    await finger.slide(
      row(page, "Alpha"),
      pileHeader(page, "Games"),
      "middle",
      600,
    );
    await expect(rowTitles(page)).toHaveText(["Bravo", "Charlie"]);
    await expect(pileHeader(page, "Games")).toContainText("(1)");
  });
});
