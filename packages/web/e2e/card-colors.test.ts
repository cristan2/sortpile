import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { startDrag } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/** User flows of U2: the Card colour (SPEC §7.7). Each test starts with one Card on one List. */

const card = (page: Page) => page.locator(".card").first();
const dialog = (page: Page) => page.getByRole("dialog", { name: "Edit card" });
const mainMenu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

/** The preset blue's light and dark values, as `theme.css` has them. */
const BLUE = { light: "rgb(220, 231, 247)", dark: "rgb(38, 53, 79)" };

const background = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundColor);
/** An uncoloured Card's background: the List's own surface, which it has opaque (U11). */
const uncoloured = (page: Page) => background(page.locator(".list").first());
const color = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).color);

/** Takes the pointer and the focus off the Card, once the editor has closed. */
async function leave(page: Page): Promise<void> {
  await expect(dialog(page)).toBeHidden();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
}

/** Opens the Card editor, picks a colour by its radio's name, and saves. */
async function pick(page: Page, name: string): Promise<void> {
  await card(page).dblclick();
  await dialog(page).getByRole("radio", { name, exact: true }).check();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
  const add = page.getByRole("textbox", { name: "Add card to Next" });
  await add.fill("Hades");
  await add.press("Enter");
  await add.blur();
});

test("a preset fills the Card in every face and both themes, and undo takes it back", async ({
  page,
}) => {
  expect(await background(card(page))).toBe(await uncoloured(page));
  await pick(page, "Blue");
  expect(await background(card(page))).toBe(BLUE.light);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await background(card(page))).toBe(BLUE.dark);
  for (const view of ["Compact view", "Simple view"]) {
    await page.getByRole("checkbox", { name: view }).check();
    expect(await background(card(page))).toBe(BLUE.dark);
  }

  // The editor shows the Card's colour as chosen.
  await card(page).dblclick();
  await expect(dialog(page).getByRole("radio", { name: "Blue" })).toBeChecked();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  await pick(page, "None");
  // Focused, a Card with no colour has the highlight's tint (§7.2).
  await leave(page);
  expect(await background(card(page))).toBe(await uncoloured(page));
  expect(await card(page).getAttribute("class")).not.toMatch(/color-|custom/);
  expect(await card(page).getAttribute("style")).toBeNull();
  await page.keyboard.press("Control+z");
  await expect(card(page)).toHaveClass(/color-blue/);
});

test("a custom dark colour gets white text, a light one black, the same in both themes", async ({
  page,
}) => {
  await card(page).dblclick();
  // Choosing the colour picks Custom.
  await dialog(page).getByLabel("Custom colour").fill("#1a2b3c");
  await expect(
    dialog(page).getByRole("radio", { name: "Custom" }),
  ).toBeChecked();
  await dialog(page).getByRole("button", { name: "Save" }).click();
  // The badge's text shows only while the Card is neither hovered nor focused (§7.8).
  await leave(page);
  const title = card(page).locator(".title");
  const rank = card(page).locator(".rank");
  expect(await background(card(page))).toBe("rgb(26, 43, 60)");
  expect(await color(title)).toBe("rgb(255, 255, 255)");
  expect(await color(rank)).toBe("rgb(255, 255, 255)");
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await background(card(page))).toBe("rgb(26, 43, 60)");
  expect(await color(rank)).toBe("rgb(255, 255, 255)");

  await card(page).dblclick();
  await dialog(page).getByLabel("Custom colour").fill("#f0e68c");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await leave(page);
  expect(await color(rank)).toBe("rgb(0, 0, 0)");
});

test("the < control sits on the Card's colour, and hovered on a custom colour keeps it", async ({
  page,
}) => {
  await pick(page, "Blue");
  const remove = card(page).getByRole("button", { name: "Move to Pile" });
  await card(page).focus();
  expect(await background(remove)).toBe(BLUE.light);

  await card(page).dblclick();
  await dialog(page).getByLabel("Custom colour").fill("#1a2b3c");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await remove.hover();
  expect(await background(remove)).toBe("rgb(26, 43, 60)");
  expect(await color(remove)).toBe("rgb(255, 255, 255)");

  // Its focus ring is in the text's white: the theme's blue could vanish into the colour.
  await card(page).focus();
  await page.keyboard.press("Tab");
  const focused = card(page).locator(":focus-visible");
  await expect(focused).toHaveCount(1);
  await expect(focused).toHaveCSS("outline-color", "rgb(255, 255, 255)");
});

test("the drag ghost copies the colour", async ({ page }) => {
  await pick(page, "Blue");
  await startDrag(page, card(page));
  const ghost = page.locator(".drag-ghost .card");
  await expect(ghost).toBeVisible();
  expect(await background(ghost)).toBe(BLUE.light);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("a Backup carries the colour", async ({ page }) => {
  await pick(page, "Blue");
  await mainMenu(page).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const text = await readFile(await (await pending).path(), "utf8");
  expect(text).toMatch(/"color":\s*"blue"/);

  await pick(page, "None");
  await mainMenu(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(card(page)).toHaveClass(/color-blue/);
});
