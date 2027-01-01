import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B21: the Default Pile, which takes what is added in a List's box, and a Board's own (SPEC
 * §4.9, §7.2). Each test starts on the Board "Reading" with a List "Next", beside the Board "Play" with a List
 * "Soon", and with the Own piles "Articles" and "Games".
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  pile(page, name).locator("button.header");
/** The marks on the Piles' rows, each with its Pile's name. */
const marks = (page: Page) => panel(page).locator(".header:has(.mark)");
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const menu = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: `Pile menu: ${name}` });
const command = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true });

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

async function makePile(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("button", { name: "+ New pile" }).click();
  const field = page.getByRole("textbox", { name: "New pile name" });
  await field.fill(name);
  await field.press("Enter");
  await expect(pileHeader(page, name)).toHaveAttribute("aria-expanded", "true");
}

/** Opens a Pile, if it isn't, and picks a command of its menu. */
async function choose(page: Page, name: string, item: string): Promise<void> {
  const header = pileHeader(page, name);
  if ((await header.getAttribute("aria-expanded")) === "false")
    await header.click();
  await menu(page, name).click();
  await command(page, item).click();
}

async function openBoard(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** Adds a line in a List's box, and expects its Card there and its Item in a Pile. */
async function expectAddedTo(
  page: Page,
  listTitle: string,
  text: string,
  pileName: string,
): Promise<void> {
  const box = list(page, listTitle).getByRole("textbox");
  await box.fill(text);
  await box.press("Enter");
  await expect(
    list(page, listTitle).locator(".card .title", { hasText: text }),
  ).toBeVisible();
  const header = pileHeader(page, pileName);
  if ((await header.getAttribute("aria-expanded")) === "false")
    await header.click();
  await expect(
    pile(page, pileName).locator(".item .title", { hasText: text }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Play");
  await addList(page, "Soon");
  await expect(marks(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByRole("textbox", { name: "New board name" }).fill("Reading");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await addList(page, "Next");
  await makePile(page, "Articles");
  await makePile(page, "Games");
  await page.getByRole("checkbox", { name: "Show placed" }).check();
});

test("the main default takes what is added on any Board", async ({ page }) => {
  await expect(marks(page)).toHaveText(/^\s*My pile\s+default\s/);
  await expectAddedTo(page, "Next", "On naming", "My pile");

  await choose(page, "Articles", "Make default");
  await expect(menu(page, "Articles")).toBeFocused();
  await expect(marks(page)).toHaveText(/^\s*Articles\s+default\s/);
  await expectAddedTo(page, "Next", "On testing", "Articles");
  await menu(page, "Articles").click();
  await expect(command(page, "Use for this board")).toBeVisible();
  await expect(command(page, "Make default")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openBoard(page, "Play");
  await expectAddedTo(page, "Soon", "On playing", "Articles");
  await page.reload();
  await expect(marks(page)).toHaveText(/^\s*Articles\s+default\s/);
});

test("a Board's own default comes first there, until it is cleared", async ({
  page,
}) => {
  await choose(page, "Games", "Use for this board");
  await expect(marks(page)).toHaveText(/^\s*Games\s+default here\s/);
  await expectAddedTo(page, "Next", "Chess", "Games");

  await page.reload();
  await expect(marks(page)).toHaveText(/^\s*Games\s+default here\s/);
  // The results of a search of all Piles say it too.
  const search = panel(page).getByRole("searchbox", {
    name: "Search all piles",
  });
  await search.fill("chess");
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(
    panel(page).locator("[data-found-pile] .header .mark"),
  ).toHaveText("default here");
  await search.fill("");

  // The other Board still follows the main default, which changes meanwhile.
  await openBoard(page, "Play");
  await expect(marks(page)).toHaveText(/^\s*My pile\s+default\s/);
  await choose(page, "Articles", "Make default");
  await expectAddedTo(page, "Soon", "On playing", "Articles");

  await openBoard(page, "Reading");
  await expect(marks(page)).toHaveText(/^\s*Games\s+default here\s/);
  await choose(page, "Games", "Stop using for this board");
  // Chess, added there, can stay (B23).
  await page.getByRole("button", { name: "Leave it in Games" }).click();
  await expect(marks(page)).toHaveText(/^\s*Articles\s+default\s/);
  await expectAddedTo(page, "Next", "On naming", "Articles");
});

test("a locked Board can get its own default, and a hidden Pile can be it", async ({
  page,
}) => {
  const lock = page.getByRole("button", { name: "Lock board" });
  await lock.click();
  await choose(page, "Games", "Use for this board");
  await expect(marks(page)).toHaveText(/^\s*Games\s+default here\s/);
  await lock.click();
  await choose(page, "Games", "Hide on this board");
  await expect(marks(page)).toHaveCount(0);
  const box = list(page, "Next").getByRole("textbox");
  await box.fill("Chess");
  await box.press("Enter");
  await openBoard(page, "Play");
  await expect(
    pile(page, "Games").locator(".item .title", { hasText: "Chess" }),
  ).toBeVisible();
});

test("deleting a default says what takes its place, and undo brings it back", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  await choose(page, "Articles", "Make default");
  await choose(page, "Games", "Use for this board");
  await expectAddedTo(page, "Next", "Chess", "Games");
  await choose(page, "Games", "Delete pile…");
  await expect(dialog).toContainText(
    "It is the default of 1 Board. Articles takes its place.",
  );
  await dialog.getByRole("button", { name: "Move 1 Item to My pile" }).click();
  await expect(marks(page)).toHaveText(/^\s*Articles\s+default\s/);

  await expectAddedTo(page, "Next", "On naming", "Articles");
  await choose(page, "Articles", "Delete pile…");
  await expect(dialog).toContainText(
    "It is the default pile. My pile takes its place.",
  );
  await dialog.getByRole("button", { name: "Move 1 Item to My pile" }).click();
  // My pile is the only one left: nothing to say or to choose.
  await expect(marks(page)).toHaveCount(0);
  await menu(page, "My pile").click();
  await expect(command(page, "Colour…")).toBeVisible();
  await expect(command(page, "Use for this board")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(command(page, "Colour…")).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(marks(page)).toHaveText(/^\s*Articles\s+default\s/);
});
