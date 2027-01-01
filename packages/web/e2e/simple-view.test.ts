import { expect, test, type Locator, type Page } from "@playwright/test";
import { COMPACT_CARD_PHONE_SCALE } from "../src/columnLayout.ts";
import { dragTo, startDrag } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/** User flows of B25: Simple view (SPEC §7.3). Each test starts with a List of two links and a text. */

const HADES = "https://store.example/hades";
const TUNIC = "https://store.example/tunic";
const TEXT = "Buy milk";
const HEIGHT = 720;

const toggle = (page: Page, name: string) =>
  page.getByRole("checkbox", { name, exact: true });
const compact = (page: Page) => toggle(page, "Compact view");
const simple = (page: Page) => toggle(page, "Simple view");
const list = (page: Page) => page.getByRole("region", { name: "Next" });
const header = (page: Page) => list(page).locator("header");
const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const titles = (page: Page) => page.locator(".card .title");
const cardEditor = (page: Page) =>
  page.getByRole("dialog", { name: "Edit card" });

const css = (locator: Locator, property: string) =>
  locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
const height = async (locator: Locator) =>
  (await locator.boundingBox())!.height;

/** Takes the pointer and the focus off the Cards. */
async function leave(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
}

test.use({ locale: "en-US", viewport: { width: 1280, height: HEIGHT } });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/previews", async (route) => {
    const fetchedAt = Date.now();
    const site = "Store";
    const price = { amount: 2159, currency: "EUR", fetchedAt };
    await route.fulfill({
      json: {
        previews: {
          [HADES]: { title: "Hades", site, price, fetchedAt },
          [TUNIC]: { title: "Tunic", site, fetchedAt },
        },
      },
    });
  });
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
  const add = page.getByRole("textbox", { name: "Add card to Next" });
  for (const line of [HADES, TUNIC, TEXT]) {
    await add.fill(line);
    await add.press("Enter");
  }
  await expect(titles(page)).toHaveText(["Hades", "Tunic", TEXT]);
  await leave(page);
});

test("Compact view and Simple view turn each other off, one undo brings back the one before, and a reload keeps it", async ({
  page,
}) => {
  await compact(page).check();
  await simple(page).check();
  await expect(compact(page)).not.toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(compact(page)).toBeChecked();
  await expect(simple(page)).not.toBeChecked();
  await page.keyboard.press("Control+y");
  await expect(simple(page)).toBeChecked();

  await page.reload();
  await expect(simple(page)).toBeChecked();
  await expect(compact(page)).not.toBeChecked();
  await compact(page).check();
  await expect(simple(page)).not.toBeChecked();
  await compact(page).uncheck();
  await expect(page.locator(".board")).not.toHaveClass(/compact|simple/);
});

test("a Card is one line with its Rank, title and Price, and no box but a line under it", async ({
  page,
}) => {
  await compact(page).check();
  const compactHeight = await height(card(page, "Hades"));
  await simple(page).check();
  const hades = card(page, "Hades");
  await expect(hades.locator(".rank")).toHaveText("#1");
  await expect(hades.locator(".amount")).toHaveText("€21.59");
  await expect(hades.locator(".facts")).toBeHidden();
  expect(await css(hades, "border-width")).toBe("0px 0px 1px");
  expect(await css(hades, "border-radius")).toBe("0px");
  expect(await height(hades)).toBeLessThan(compactHeight);

  // No gap to the next one.
  const box = (await hades.boundingBox())!;
  const next = (await card(page, "Tunic").boundingBox())!;
  expect(next.y).toBeCloseTo(box.y + box.height, 1);
});

test("a title looks like a link only on a hovered Card or with the keyboard's focus, struck through when Checked", async ({
  page,
}) => {
  await simple(page).check();
  await leave(page);
  const hades = card(page, "Hades");
  const link = hades.getByRole("link");
  const line = () => css(link, "text-decoration-line");
  const text = await css(card(page, TEXT).locator(".title"), "color");
  expect(await css(link, "color")).toBe(text);
  expect(await line()).toBe("none");

  await hades.hover();
  expect(await css(link, "color")).not.toBe(text);
  expect(await line()).toBe("underline");

  await hades.getByRole("checkbox").click();
  await expect(hades.getByRole("checkbox")).toBeChecked();
  expect(await line()).toBe("underline line-through");
  await leave(page);
  expect(await line()).toBe("line-through");

  const tunic = card(page, "Tunic");
  await tunic.focus();
  await page.keyboard.press("Tab");
  await expect(tunic.getByRole("link")).toBeFocused();
  expect(await css(tunic.getByRole("link"), "text-decoration-line")).toBe(
    "underline",
  );
});

test("an open List has a line under its header in its title's colour, and keeps its count and total", async ({
  page,
}) => {
  const line = () => css(header(page), "border-bottom-color");
  await simple(page).check();
  await expect(header(page).locator(".count")).toHaveText("(3)");
  await expect(header(page).locator(".total")).toHaveText("€21.59");
  expect(await css(header(page), "border-bottom-width")).toBe("1px");
  const title = header(page).getByRole("button", { name: "Next", exact: true });
  expect(await line()).toBe(await css(title, "color"));

  // White on a dark List colour, as the title is.
  await page.getByRole("button", { name: "List menu: Next" }).click();
  await page.getByRole("button", { name: "Colour…" }).click();
  const dialog = page.getByRole("dialog", { name: "List colour" });
  await dialog.locator("input[type=color]").fill("#102030");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  expect(await line()).toBe("rgb(255, 255, 255)");
  expect(await css(title, "color")).toBe("rgb(255, 255, 255)");

  const open = await height(header(page));
  await page.getByRole("button", { name: "Collapse list" }).click();
  expect(await css(header(page), "border-bottom-width")).toBe("0px");
  expect(await height(header(page))).toBe(open);
});

test("on a dark custom Card colour the title is white, hovered or not", async ({
  page,
}) => {
  await simple(page).check();
  const hades = card(page, "Hades");
  await hades.dblclick();
  await cardEditor(page).getByLabel("Custom colour").fill("#1a2b3c");
  await cardEditor(page).getByRole("button", { name: "Save" }).click();
  await expect(cardEditor(page)).toBeHidden();
  await leave(page);
  expect(await css(hades, "background-color")).toBe("rgb(26, 43, 60)");
  const link = hades.getByRole("link");
  expect(await css(link, "color")).toBe("rgb(255, 255, 255)");
  await hades.hover();
  expect(await css(link, "color")).toBe("rgb(255, 255, 255)");
});

test("a Card drags by its line, and a double-click edits it", async ({
  page,
}) => {
  await simple(page).check();
  await dragTo(page, card(page, TEXT), card(page, "Hades"), "before");
  await expect(titles(page)).toHaveText([TEXT, "Hades", "Tunic"]);
  await card(page, TEXT).dblclick();
  await expect(cardEditor(page)).toBeVisible();
});

test("a locked Board can change its view", async ({ page }) => {
  await page.getByRole("button", { name: "Lock board" }).click();
  await simple(page).check();
  await expect(simple(page)).toBeChecked();
  await expect(page.locator(".board")).toHaveClass(/simple/);
});

test("on a phone a Card is taller", async ({ page }) => {
  await simple(page).check();
  const short = await height(card(page, "Hades"));
  await page.setViewportSize({ width: 390, height: HEIGHT });
  await expect
    .poll(async () => (await height(card(page, "Hades"))) / short)
    .toBeCloseTo(COMPACT_CARD_PHONE_SCALE, 1);
});

test("a Card shows its List's colour in Simple view alone, unless it has its own", async ({
  page,
}) => {
  const background = (locator: Locator) => css(locator, "background-color");
  const title = (text: string) => card(page, text).locator(".title");
  const setListColor = async (pick: (dialog: Locator) => Promise<void>) => {
    await page.getByRole("button", { name: "List menu: Next" }).click();
    await page.getByRole("button", { name: "Colour…" }).click();
    const dialog = page.getByRole("dialog", { name: "List colour" });
    await pick(dialog);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await leave(page);
  };
  const plain = await background(card(page, TEXT));
  await card(page, "Tunic").dblclick();
  await cardEditor(page).getByRole("radio", { name: "Blue" }).check();
  await cardEditor(page).getByRole("button", { name: "Save" }).click();
  await leave(page);
  const own = await background(card(page, "Tunic"));

  await setListColor((dialog) =>
    dialog.getByRole("radio", { name: "Red" }).check(),
  );
  expect(await background(card(page, TEXT))).toBe(plain);
  await simple(page).check();
  await leave(page);
  const red = await background(list(page));
  expect(red).not.toBe(plain);
  expect(await background(card(page, TEXT))).toBe(red);
  expect(await background(card(page, "Tunic"))).toBe(own);

  // Focused, it keeps the colour under its outline. Hovered, its link is the shade for a List's preset.
  await card(page, TEXT).focus();
  expect(await background(card(page, TEXT))).toBe(red);
  await card(page, "Hades").hover();
  expect(await css(card(page, "Hades").getByRole("link"), "color")).toBe(
    "rgb(8, 66, 160)",
  );

  // A colour shows as it is picked, and Cancel brings the old one back.
  await page.getByRole("button", { name: "List menu: Next" }).click();
  await page.getByRole("button", { name: "Colour…" }).click();
  const picker = page.getByRole("dialog", { name: "List colour" });
  await picker.getByRole("radio", { name: "Green" }).check();
  expect(await background(card(page, TEXT))).toBe(await background(list(page)));
  expect(await background(card(page, TEXT))).not.toBe(red);
  await picker.getByRole("button", { name: "Cancel" }).click();
  expect(await background(card(page, TEXT))).toBe(red);

  // Its ghost, which is outside the List, has the colour too.
  await startDrag(page, card(page, TEXT));
  expect(await background(page.locator(".drag-ghost .card"))).toBe(red);
  await page.keyboard.press("Escape");
  await page.mouse.up();

  await setListColor((dialog) =>
    dialog.locator("input[type=color]").fill("#102030"),
  );
  expect(await background(card(page, TEXT))).toBe("rgb(16, 32, 48)");
  expect(await css(title(TEXT), "color")).toBe("rgb(255, 255, 255)");
  await compact(page).check();
  expect(await background(card(page, TEXT))).toBe(plain);
});
