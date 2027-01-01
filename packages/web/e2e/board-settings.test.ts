import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B23: the Board settings (SPEC §7.1, §7.7), and moving the Items on a Board to its new Default Pile
 * (§4.9). Each test starts on the Board "Reading" with Alpha and Bravo of My pile on its List "Next", and the Own
 * piles "Articles" and "Games".
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileHeader = (page: Page, name: string) =>
  panel(page)
    .getByRole("region", { name, exact: true })
    .locator("button.header");
const bar = (page: Page) => page.locator(".top-bar");
const menuButton = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });
const settings = (page: Page) =>
  page.getByRole("dialog", { name: "Board settings" });
const offer = (page: Page) => settings(page).getByRole("checkbox");
const background = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((node) => getComputedStyle(node).backgroundColor);

async function makePile(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("button", { name: "+ New pile" }).click();
  const field = page.getByRole("textbox", { name: "New pile name" });
  await field.fill(name);
  await field.press("Enter");
  await expect(pileHeader(page, name)).toHaveAttribute("aria-expanded", "true");
}

async function openSettings(page: Page, name = "Reading"): Promise<void> {
  await menuButton(page).click();
  await page.getByRole("button", { name: `Board settings: ${name}` }).click();
  await expect(settings(page)).toBeVisible();
}

const save = (page: Page) =>
  settings(page).getByRole("button", { name: "Save" }).click();

/** Opens a Pile, if it isn't, and picks a command of its menu. */
async function choose(page: Page, name: string, item: string): Promise<void> {
  const header = pileHeader(page, name);
  if ((await header.getAttribute("aria-expanded")) === "false")
    await header.click();
  await panel(page)
    .getByRole("button", { name: `Pile menu: ${name}` })
    .click();
  await panel(page).getByRole("button", { name: item, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const box = page
    .getByRole("region", { name: "Next", exact: true })
    .getByRole("textbox");
  await box.fill("Alpha\nBravo");
  await box.press("Enter");
  await expect(page.locator(".card")).toHaveCount(2);
  await makePile(page, "Articles");
  await makePile(page, "Games");
});

test("a Save changes the name, the colour and the default Pile as one step", async ({
  page,
}) => {
  await openSettings(page);
  await settings(page).getByRole("textbox", { name: "Name" }).fill("Books");
  await settings(page).getByRole("radio", { name: "Teal" }).check();
  await settings(page)
    .getByRole("combobox", { name: "Default pile" })
    .selectOption({ label: "Articles" });
  await expect(offer(page)).not.toBeChecked();
  await settings(page)
    .getByText("Also move the 2 Items on this board from My pile to Articles")
    .click();
  await save(page);
  await expect(settings(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Books");
  await expect(bar(page)).toHaveClass(/colored/);
  await expect(pileHeader(page, "Articles")).toContainText("default here");
  await expect(pileHeader(page, "Articles")).toContainText("(2)");

  // "Move to Pile" leaves the Item in the Pile it was moved to.
  await page.locator(".card", { hasText: "Alpha" }).focus();
  await page.keyboard.press("Delete");
  await expect(page.locator(".card")).toHaveCount(1);
  await pileHeader(page, "Articles").click();
  await expect(panel(page).locator(".item .title")).toHaveText(["Alpha"]);
  await page.keyboard.press("Control+z");

  await page.reload();
  await expect(bar(page)).toHaveClass(/colored/);
  await openSettings(page, "Books");
  await expect(
    settings(page).getByRole("radio", { name: "Teal" }),
  ).toBeChecked();
});

test("one undo takes back all that a Save changed", async ({ page }) => {
  await openSettings(page);
  await settings(page).getByRole("textbox", { name: "Name" }).fill("Books");
  await settings(page).getByRole("radio", { name: "Teal" }).check();
  await settings(page)
    .getByRole("combobox", { name: "Default pile" })
    .selectOption({ label: "Articles" });
  await offer(page).check();
  await save(page);
  await expect(pileHeader(page, "Articles")).toContainText("(2)");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reading");
  await expect(bar(page)).not.toHaveClass(/colored/);
  await expect(pileHeader(page, "My pile")).toContainText("default");
  await expect(pileHeader(page, "Articles")).toContainText("(0)");
});

test("a picked colour shows on the bar before it is saved, and Esc brings the old one back", async ({
  page,
}) => {
  const plain = await background(page, ".top-bar");
  await openSettings(page);
  await settings(page).getByLabel("Custom colour").fill("#102030");
  await expect.poll(() => background(page, ".top-bar")).toBe("rgb(16, 32, 48)");
  // White text on the bar, and the theme's own in the dialog, which is inside it.
  const color = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => getComputedStyle(node).color);
  expect(await color(".board-name .name")).toBe("rgb(255, 255, 255)");
  for (const part of [".toggle", ".brand", ".menu > button"])
    expect(await color(`.top-bar ${part}`), part).toBe("rgb(255, 255, 255)");
  expect(await background(page, "dialog[open]")).toBe(plain);
  await page.keyboard.press("Escape");
  await expect.poll(() => background(page, ".top-bar")).toBe(plain);
  await menuButton(page).click();
  expect(await background(page, ".top-bar .menu .panel")).toBe(plain);
});

test("another Board's colour shows only once it is open", async ({ page }) => {
  await menuButton(page).click();
  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByRole("textbox", { name: "New board name" }).fill("Play");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await openSettings(page, "Reading");
  await settings(page).getByRole("radio", { name: "Red" }).check();
  await expect(bar(page)).not.toHaveClass(/colored/);
  await save(page);
  await expect(bar(page)).not.toHaveClass(/colored/);
  await menuButton(page).click();
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(bar(page)).toHaveClass(/colored/);
});

test("Use for this board asks whether the Items on it move too", async ({
  page,
}) => {
  const question = page.getByRole("dialog", { name: "Use Articles for" });
  await choose(page, "Articles", "Use for this board");
  await expect(question).toContainText("2 Items already on it are in My pile");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(pileHeader(page, "My pile")).toContainText("default");

  await choose(page, "Articles", "Use for this board");
  await question.getByRole("button", { name: "Leave them in My pile" }).click();
  await expect(pileHeader(page, "Articles")).toContainText("default here");
  await expect(pileHeader(page, "My pile")).toContainText("(2)");

  // Chosen already, the settings still offer them.
  await openSettings(page);
  await offer(page).check();
  await save(page);
  await expect(pileHeader(page, "My pile")).toContainText("(0)");

  // Back to the main default, with them.
  await choose(page, "Articles", "Stop using for this board");
  await page
    .getByRole("dialog", { name: "Use My pile for" })
    .getByRole("button", { name: "Move 2 Items" })
    .click();
  await expect(pileHeader(page, "My pile")).toContainText("default");
  await expect(pileHeader(page, "My pile")).toContainText("(2)");

  // Moved, an Item stays in its new Pile when its Card goes ("Move to Pile").
  await choose(page, "Articles", "Use for this board");
  await question.getByRole("button", { name: "Move 2 Items" }).click();
  await page.locator(".card", { hasText: "Alpha" }).focus();
  await page.keyboard.press("Delete");
  await expect(panel(page).locator(".item .title")).toHaveText(["Alpha"]);
});
