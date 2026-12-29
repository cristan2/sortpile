import { expect, test, type Locator, type Page } from "@playwright/test";
import { startDrag } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of U22: the Pile colour (SPEC §7.7). Each test starts with My pile and the Pile "Wishlist"
 * of a Source, which is open.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const headerRow = (page: Page, pile: string) =>
  panel(page)
    .getByRole("region", { name: pile, exact: true })
    .locator(".header-row");
const dialogOf = (page: Page) =>
  page.getByRole("dialog", { name: "Pile colour" });
const swatch = (page: Page, name: string) =>
  dialogOf(page).getByRole("radio", { name, exact: true });

/** The List presets, which a Pile takes, light unless they say so, as `theme.css` has them. */
const BLUE = "rgb(198, 208, 222)";
const BLUE_DARK = "rgb(34, 48, 71)";
const NONE = "rgba(0, 0, 0, 0)";
const WHITE = "rgb(255, 255, 255)";

const hasBackground = (locator: Locator, color: string) =>
  expect(locator).toHaveCSS("background-color", color);

async function openColour(page: Page, pile: string): Promise<void> {
  await page.getByRole("button", { name: `Pile menu: ${pile}` }).click();
  await page.getByRole("button", { name: "Colour…" }).click();
  await expect(dialogOf(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill("Alpha\nBravo");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
});

test("a Pile's colour previews, Cancel and Esc take it back, and a saved one shows open, closed, dark and after a reload", async ({
  page,
}) => {
  const row = headerRow(page, "Wishlist");
  for (const leave of ["Cancel", "Esc"]) {
    await openColour(page, "Wishlist");
    await swatch(page, "Blue").click();
    await hasBackground(row, BLUE);
    if (leave === "Esc") await page.keyboard.press("Escape");
    else await dialogOf(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialogOf(page)).toBeHidden();
    await hasBackground(row, NONE);
  }

  await openColour(page, "Wishlist");
  await swatch(page, "Blue").dblclick();
  await expect(dialogOf(page)).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Pile menu: Wishlist" }),
  ).toBeFocused();
  await hasBackground(row, BLUE);
  await hasBackground(headerRow(page, "My pile"), NONE);

  await row.getByRole("button", { name: /^Wishlist/ }).click();
  await expect(row).toContainText("(2)");
  await hasBackground(row, BLUE);
  await page.reload();
  await hasBackground(row, BLUE);
  await page.emulateMedia({ colorScheme: "dark" });
  await hasBackground(row, BLUE_DARK);
});

test("only a saved Pile colour is an undo step", async ({ page }) => {
  const row = headerRow(page, "Wishlist");
  await openColour(page, "Wishlist");
  await swatch(page, "Blue").dblclick();
  await openColour(page, "Wishlist");
  await swatch(page, "Red").click();
  await page.keyboard.press("Escape");
  await expect(dialogOf(page)).toBeHidden();
  await hasBackground(row, BLUE);
  await page.keyboard.press("Control+z");
  await hasBackground(row, NONE);
  await expect(row).toBeVisible();
});

test("My pile takes a custom colour, with readable text, on its drag ghost too", async ({
  page,
}) => {
  const row = headerRow(page, "My pile");
  await row.getByRole("button", { name: /^My pile/ }).click();
  await openColour(page, "My pile");
  await dialogOf(page).getByLabel("Custom colour").fill("#1a2b3c");
  await dialogOf(page).getByRole("button", { name: "Save" }).click();
  await hasBackground(row, "rgb(26, 43, 60)");
  await expect(row.locator(".name")).toHaveCSS("color", WHITE);
  await expect(row.locator(".counts")).toHaveCSS("color", WHITE);

  // The white focus outline stays on the colour: around the row it would be on the panel's white.
  await page.keyboard.press("Shift+Tab");
  const name = row.getByRole("button", { name: /^My pile/ });
  await expect(name).toBeFocused();
  await expect(name).toHaveCSS("outline-color", WHITE);
  await expect(name).toHaveCSS("outline-offset", "-2px");

  await startDrag(page, row.locator(".name"));
  const ghost = page.locator(".drag-ghost .header-row");
  await hasBackground(ghost, "rgb(26, 43, 60)");
  await expect(ghost.locator(".counts")).toHaveCSS("color", WHITE);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("on a phone the open Pile's sticky header row keeps its colour", async ({
  page,
}) => {
  await openColour(page, "Wishlist");
  await swatch(page, "Blue").dblclick();
  await page.setViewportSize({ width: 390, height: 800 });
  const row = headerRow(page, "Wishlist");
  await expect(row).toHaveCSS("position", "sticky");
  await hasBackground(row, BLUE);
});

test("in the results of the search of all Piles, a header row looks as the closed Pile's, in its colour", async ({
  page,
}) => {
  await openColour(page, "Wishlist");
  await swatch(page, "Blue").dblclick();
  await expect(dialogOf(page)).toBeHidden();
  const addToMyPile = page.getByRole("textbox", { name: "Add to My pile" });
  await headerRow(page, "My pile").getByRole("button").click();
  await addToMyPile.fill("Alpha two");
  await addToMyPile.press("Enter");
  await openColour(page, "My pile");
  await dialogOf(page).getByLabel("Custom colour").fill("#1a2b3c");
  await dialogOf(page).getByRole("button", { name: "Save" }).click();
  await headerRow(page, "My pile")
    .getByRole("button", { name: /^My pile/ })
    .click();

  /** The size and the styles that the two must share. Not the cursor: only the panel's row drags. */
  const looks = async (row: Locator) => {
    const box = (await row.boundingBox())!;
    const styles = await row.evaluate((element) =>
      [
        element,
        ...element.querySelectorAll("button, .logo, .name, .counts"),
      ].map((part) => {
        const css = getComputedStyle(part);
        return [
          css.backgroundColor,
          css.color,
          css.font,
          css.padding,
          css.border,
        ];
      }),
    );
    return { x: box.x, width: box.width, height: box.height, styles };
  };
  const search = page.getByRole("searchbox", { name: "Search all piles" });
  for (const [pile, color, colorScheme] of [
    ["Wishlist", BLUE, "light"],
    ["Wishlist", BLUE_DARK, "dark"],
    ["My pile", "rgb(26, 43, 60)", "light"],
    ["My pile", "rgb(26, 43, 60)", "dark"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    const inPanel = await looks(headerRow(page, pile));
    await search.fill("alpha");
    const found = panel(page)
      .getByRole("region", { name: `Found in ${pile}` })
      .locator(".header-row");
    await hasBackground(found, color);
    await expect(found).toContainText("(1)");
    await expect(found.getByRole("button")).toHaveCSS("cursor", "pointer");
    await page.mouse.move(0, 0);
    expect(await looks(found)).toEqual(inPanel);
    await found.getByRole("button").click();
    await expect(found.getByRole("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await hasBackground(found, color);
    await search.fill("");
  }
});

for (const [name, viewport] of [
  ["a desktop", { width: 1280, height: 720 }],
  ["a phone", { width: 375, height: 740 }],
] as const)
  test(`My pile's row shows the logo and is no taller, on ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const mine = headerRow(page, "My pile");
    const logo = mine.locator(".logo");
    const other = headerRow(page, "Wishlist");
    const height = async (row: Locator) => (await row.boundingBox())!.height;
    const openHeight = await height(other);
    /** The gap between the logo and the name. */
    const gap = async () => {
      const box = (await logo.boundingBox())!;
      const name = (await mine.locator(".name").boundingBox())!;
      return name.x - (box.x + box.width);
    };

    // Closed, beside another closed Pile. The logo has the accent colour.
    await page.getByRole("button", { name: /^Wishlist/ }).click();
    for (const shown of [logo, page.getByRole("banner").locator(".logo")]) {
      await expect(shown).toBeVisible();
      // Without its mask it would be a plain square.
      await expect(shown).toHaveCSS("mask-image", /^url\(.*svg/);
    }
    await expect(other.locator(".logo")).toHaveCount(0);
    expect(await height(mine)).toBe(await height(other));
    await hasBackground(logo, "rgb(11, 87, 208)");
    const closedGap = await gap();

    // Open, and on a colour, where it has the text's.
    await page.getByRole("button", { name: /^My pile/ }).click();
    expect(await height(mine)).toBe(openHeight);
    expect(await gap()).toBeCloseTo(closedGap);
    await openColour(page, "My pile");
    await swatch(page, "Blue").click();
    await hasBackground(mine, BLUE);
    await hasBackground(logo, "rgb(26, 26, 26)");

    // Where the system sets the colours, it has the colour of the system's text.
    await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
    await hasBackground(logo, WHITE);
  });
