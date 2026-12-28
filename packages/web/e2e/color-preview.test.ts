import { expect, test, type Locator, type Page } from "@playwright/test";
import { startDrag } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of U15: the List colour, and the live preview and double-click of both colour pickers
 * (SPEC §7.7). Each test starts with one Card on one List.
 */

const card = (page: Page) => page.locator(".card").first();
const list = (page: Page) => page.locator("section.list").first();
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });
const cardDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Edit card" });
const listDialog = (page: Page) =>
  page.getByRole("dialog", { name: "List colour" });
const listMenu = (page: Page) =>
  page.getByRole("button", { name: "List menu: Next" });

/** The presets' values for a Card and a List, light unless they say so, as `theme.css` has them. */
const BLUE = "rgb(220, 231, 247)";
const LIST_BLUE = "rgb(198, 208, 222)";
const LIST_BLUE_DARK = "rgb(34, 48, 71)";
const GREEN = "rgb(223, 240, 220)";
const LIST_GREEN = "rgb(201, 216, 198)";
const WHITE = "rgb(255, 255, 255)";

const css = (locator: Locator, name: string) =>
  locator.evaluate((e, n) => getComputedStyle(e).getPropertyValue(n), name);
const background = (locator: Locator) => css(locator, "background-color");
const swatch = (dialog: Locator, name: string) =>
  dialog.getByRole("radio", { name, exact: true });

async function openListColour(page: Page): Promise<Locator> {
  await listMenu(page).click();
  await page.getByRole("button", { name: "Colour…" }).click();
  await expect(listDialog(page)).toBeVisible();
  return listDialog(page);
}

/** Takes the focus off the Card, which a closed dialog gives back: focused, one with no colour is tinted (§7.2). */
const leaveCard = (page: Page) => card(page).evaluate((e) => e.blur());

async function openCard(page: Page): Promise<Locator> {
  await card(page).dblclick();
  await expect(cardDialog(page)).toBeVisible();
  return cardDialog(page);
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
  const add = addBox(page);
  await add.fill("Hades");
  await add.press("Enter");
  await add.blur();
});

test("a List takes a preset, its Cards don't, and undo takes it back", async ({
  page,
}) => {
  const dialog = await openListColour(page);
  await swatch(dialog, "Blue").check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(listMenu(page)).toBeFocused();
  expect(await background(list(page))).toBe(LIST_BLUE);
  expect(await background(addBox(page))).toBe(WHITE);
  expect(await background(card(page))).toBe(WHITE);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await background(list(page))).toBe(LIST_BLUE_DARK);
  await page.emulateMedia({ colorScheme: "light" });

  await page.reload();
  await expect(list(page)).toHaveCSS("background-color", LIST_BLUE);
  await swatch(await openListColour(page), "None").dblclick();
  await expect(list(page)).toHaveCSS("background-color", WHITE);
  await page.keyboard.press("Control+z");
  await expect(list(page)).toHaveCSS("background-color", LIST_BLUE);
});

test("a custom List colour gets readable header text, on its drag ghost too, and leaves its Cards alone", async ({
  page,
}) => {
  const dialog = await openListColour(page);
  await dialog.getByLabel("Custom colour").fill("#1a2b3c");
  await expect(swatch(dialog, "Custom")).toBeChecked();
  await dialog.getByRole("button", { name: "Save" }).click();
  const header = list(page).locator("header");
  expect(await background(list(page))).toBe("rgb(26, 43, 60)");
  expect(await css(header.locator(".name"), "color")).toBe(WHITE);
  expect(await css(header.locator(".count"), "color")).toBe(WHITE);
  expect(await background(card(page))).toBe(WHITE);
  expect(await css(card(page).locator(".title"), "color")).toBe(
    "rgb(26, 26, 26)",
  );

  expect(await background(addBox(page))).toBe(WHITE);
  expect(await css(addBox(page), "color")).toBe("rgb(26, 26, 26)");

  // A focused Card's outline is inside it, on its own tint, so it keeps the theme's accent.
  await card(page).focus();
  expect(await css(card(page), "outline-color")).toBe("rgb(11, 87, 208)");
  expect(await css(card(page), "outline-offset")).toBe("-3px");

  // By the count: a press on a button isn't a drag of the header.
  await startDrag(page, header.locator(".count"));
  const ghost = page.locator(".drag-ghost header");
  await expect(ghost).toBeVisible();
  expect(await background(ghost)).toBe("rgb(26, 43, 60)");
  expect(await css(ghost.locator(".count"), "color")).toBe(WHITE);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("a picked List colour shows at once, and Cancel or Esc takes it back", async ({
  page,
}) => {
  await swatch(await openListColour(page), "Green").dblclick();
  await expect(listDialog(page)).toBeHidden();
  await expect(list(page)).toHaveCSS("background-color", LIST_GREEN);

  for (const leave of ["Cancel", "Esc"]) {
    const dialog = await openListColour(page);
    await swatch(dialog, "Blue").click();
    await expect(list(page)).toHaveCSS("background-color", LIST_BLUE);
    await swatch(dialog, "None").click();
    await expect(list(page)).toHaveCSS("background-color", WHITE);
    if (leave === "Esc") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(list(page)).toHaveCSS("background-color", LIST_GREEN);
  }
  // Only the saved colour is an undo step.
  await page.keyboard.press("Control+z");
  await expect(list(page)).toHaveCSS("background-color", WHITE);
  await expect(card(page)).toBeVisible();
});

test("a picked Card colour shows at once, Cancel and Esc take it back, and a double-click saves", async ({
  page,
}) => {
  for (const leave of ["Cancel", "Esc"]) {
    const dialog = await openCard(page);
    await swatch(dialog, "Blue").click();
    await expect(card(page)).toHaveCSS("background-color", BLUE);
    if (leave === "Esc") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await leaveCard(page);
    await expect(card(page)).toHaveCSS("background-color", WHITE);
  }

  // The double-click saves the dialog's other changes too, as Save does.
  const dialog = await openCard(page);
  await dialog.getByLabel("Title override").fill("Hades II");
  await swatch(dialog, "Green").dblclick();
  await expect(dialog).toBeHidden();
  // The Card has the focus again, and shows its new colour.
  await expect(card(page)).toBeFocused();
  await expect(card(page)).toHaveCSS("background-color", GREEN);
  await expect(card(page)).toContainText("Hades II");
  await page.keyboard.press("Control+z");
  await leaveCard(page);
  await expect(card(page)).toHaveCSS("background-color", WHITE);
  await expect(card(page)).not.toContainText("Hades II");
});

test("a double-click saves nothing while another field has a problem", async ({
  page,
}) => {
  const dialog = await openCard(page);
  await dialog.getByLabel("Price", { exact: true }).fill("lots");
  await swatch(dialog, "Green").dblclick();
  await expect(dialog.getByRole("alert")).toContainText("A price is");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await leaveCard(page);
  await expect(card(page)).toHaveCSS("background-color", WHITE);
});

test("the dialogs open beside the List they would cover", async ({ page }) => {
  // Narrow enough that a centred dialog would cover the List, with room on its right.
  await page.setViewportSize({ width: 1100, height: 700 });
  for (const open of [openListColour, openCard]) {
    const dialog = await open(page);
    const shown = (await list(page).boundingBox())!;
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(shown.x + shown.width);
    expect(box.x + box.width).toBeLessThanOrEqual(1100);
    await dialog.getByRole("button", { name: "Cancel" }).click();
  }
});
