import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B20: the Piles the user makes and fills by hand (SPEC §4.9, §7.2, §7.4). Each test starts on
 * the Board "Reading" with a List "Next", and the Own pile "Articles", empty and open.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  pile(page, name).locator("button.header");
const pileNames = (page: Page) => panel(page).locator(".pile .header .name");
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const addBox = (page: Page, name: string) =>
  page.getByRole("textbox", { name: `Add to ${name}` });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page) =>
  list(page, "Next").locator(".cards > .card .title");
const newPile = (page: Page) =>
  panel(page).getByRole("button", { name: "+ New pile" });
const nameField = (page: Page) =>
  page.getByRole("textbox", { name: "New pile name" });

async function makePile(page: Page, name: string): Promise<void> {
  await newPile(page).click();
  await nameField(page).fill(name);
  await nameField(page).press("Enter");
  await expect(addBox(page, name)).toBeFocused();
}

async function addTo(page: Page, name: string, text: string): Promise<void> {
  await addBox(page, name).fill(text);
  await addBox(page, name).press("Enter");
  await expect(addBox(page, name)).toHaveValue("");
}

async function fromMenu(page: Page, name: string, command: string) {
  await panel(page)
    .getByRole("button", { name: `Pile menu: ${name}` })
    .click();
  await panel(page).getByRole("button", { name: command }).click();
}

/** Puts the open Pile's first Item on "Next", by keyboard (§7.5). */
async function place(page: Page, title: string): Promise<void> {
  await panel(page).locator(".items > .item", { hasText: title }).click();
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
  await makePile(page, "Articles");
});

test("a new Pile takes links and text, and is there after a reload", async ({
  page,
}) => {
  await addTo(page, "Articles", "On naming\nOn testing");
  await expect(rowTitles(page)).toHaveText(["On naming", "On testing"]);
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await expect(cardTitles(page)).toHaveCount(0);
  await expect(pileHeader(page, "My pile")).toContainText("(0)");

  await page.reload();
  await expect(rowTitles(page)).toHaveText(["On naming", "On testing"]);

  // It shows wherever a Source's Pile does.
  await panel(page)
    .getByRole("searchbox", { name: "Search all piles" })
    .fill("naming");
  await expect(
    panel(page).locator("[data-found-pile] .header .name"),
  ).toHaveText(["Articles"]);
  await list(page, "Next").getByRole("textbox").fill("testing");
  await expect(page.getByRole("option", { name: /On testing/ })).toBeVisible();
});

test("its name can be given up, and nothing is made", async ({ page }) => {
  await newPile(page).click();
  await nameField(page).fill("Essays");
  await nameField(page).press("Escape");
  await expect(newPile(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await nameField(page).press("Enter");
  await expect(newPile(page)).toBeFocused();
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
});

test("making a Pile during a search of all Piles shows it", async ({
  page,
}) => {
  await panel(page)
    .getByRole("searchbox", { name: "Search all piles" })
    .fill("nothing");
  await makePile(page, "Essays");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles", "Essays"]);
});

test("is renamed from its menu; My pile can't be renamed or deleted", async ({
  page,
}) => {
  await fromMenu(page, "Articles", "Rename");
  const field = page.getByRole("textbox", { name: "Pile name", exact: true });
  await field.fill("Essays");
  await field.press("Enter");
  await expect(pileNames(page)).toHaveText(["My pile", "Essays"]);
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);

  await pileHeader(page, "My pile").click();
  await panel(page).getByRole("button", { name: "Pile menu: My pile" }).click();
  await expect(
    panel(page).getByRole("button", { name: "Colour…" }),
  ).toBeVisible();
  for (const name of ["Rename", "Delete pile…"])
    await expect(panel(page).getByRole("button", { name })).toHaveCount(0);
});

test("an empty Pile is deleted at once, and undo brings it back", async ({
  page,
}) => {
  await fromMenu(page, "Articles", "Delete pile…");
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pileHeader(page, "My pile")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
});

test("deleting a Pile can move its Items to My pile, and their Cards stay", async ({
  page,
}) => {
  await addTo(page, "Articles", "On naming\nOn testing");
  await place(page, "On naming");
  await fromMenu(page, "Articles", "Delete pile…");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Move 2 Items to My pile" }).click();
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(pileHeader(page, "My pile")).toBeFocused();
  await expect(rowTitles(page)).toHaveText(["On testing"]);
  await expect(cardTitles(page)).toHaveText(["On naming"]);

  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await expect(rowTitles(page)).toHaveText(["On testing"]);
});

test("deleting a Pile can delete its Items and Cards, but not a locked Board's", async ({
  page,
}) => {
  await addTo(page, "Articles", "On naming\nOn testing");
  await place(page, "On naming");
  const dialog = page.getByRole("dialog");
  const deleteAll = dialog.getByRole("button", {
    name: "Delete 2 Items and 1 Card",
  });

  await page.getByRole("button", { name: "Lock board" }).click();
  await fromMenu(page, "Articles", "Delete pile…");
  await deleteAll.click();
  await expect(page.getByRole("alert")).toContainText("is locked");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await page.getByRole("button", { name: "Lock board" }).click();

  await fromMenu(page, "Articles", "Delete pile…");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(cardTitles(page)).toHaveCount(1);
  await fromMenu(page, "Articles", "Delete pile…");
  await deleteAll.click();
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(rowTitles(page)).toHaveCount(0);
  await expect(cardTitles(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(cardTitles(page)).toHaveText(["On naming"]);
});

test("a Pile of one's own can be hidden on a Board", async ({ page }) => {
  await fromMenu(page, "Articles", "Hide on this board");
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(
    panel(page).getByRole("button", { name: /^Choose piles…/ }),
  ).toContainText("1 hidden");
  // No Source: nothing to refresh.
  await expect(
    panel(page).getByRole("button", { name: "Refresh all" }),
  ).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a Pile is made, filled and deleted", async ({ page }) => {
    await makePile(page, "Essays");
    await addTo(page, "Essays", "On brevity");
    await expect(rowTitles(page)).toHaveText(["On brevity"]);
    await fromMenu(page, "Essays", "Delete pile…");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Move 1 Item to My pile" })
      .click();
    await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  });
});
