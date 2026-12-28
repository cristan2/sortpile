import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/** User flows of U3: Checked Cards (SPEC §7.8, §7.6, §11.5). */

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const box = (page: Page, text: string) =>
  card(page, text).getByRole("checkbox");
const header = (page: Page) => page.locator(".list header");
const mainMenu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

/** How many Card faces were worked out so far (`devCounters.ts`). */
const cardRenders = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __sortpileRenders?: Record<string, number> })
        .__sortpileRenders?.["card"] ?? 0,
  );

const style = (locator: Locator, property: "color" | "textDecorationLine") =>
  locator.evaluate((element, p) => getComputedStyle(element)[p], property);

async function add(page: Page, text: string): Promise<void> {
  const field = page.getByRole("textbox", { name: "Add card to Next" });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await field.blur();
}

/** Opens a Card's editor, types a Manual price in euros and saves. */
async function price(page: Page, text: string, amount: string): Promise<void> {
  await card(page, text).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill(amount);
  await dialog.getByRole("combobox", { name: "Currency" }).selectOption("EUR");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
}

async function download(page: Page, command: string): Promise<string> {
  await mainMenu(page).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: command }).click();
  return readFile(await (await pending).path(), "utf8");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
  await add(page, "Hades");
  await add(page, "Celeste");
});

test("checking a Card re-renders no other Card", async ({ page }) => {
  const before = await cardRenders(page);
  await box(page, "Hades").click();
  await expect(box(page, "Hades")).toBeChecked();
  expect(await cardRenders(page)).toBe(before + 1);
});

test("the badge turns into a box on hover, and checking strikes the Card through and takes its Price off the total", async ({
  page,
}) => {
  await price(page, "Hades", "5");
  await price(page, "Celeste", "2");
  const total = header(page).locator(".total");
  await expect(total).toHaveText("€7.00");

  const badge = box(page, "Hades");
  await expect(badge).toHaveText("#1");
  await expect(badge).toHaveAccessibleName("#1 Check off Hades");
  const boxContent = () =>
    badge.evaluate((e) => getComputedStyle(e, "::after").content);
  await page.mouse.move(0, 0);
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  expect(await boxContent()).toBe("none");
  await card(page, "Hades").hover();
  expect(await boxContent()).toBe('""');

  await badge.click();
  await expect(badge).toBeChecked();
  expect(await boxContent()).toBe('"✓"');
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const part of [".title", ".details", ".price"])
    expect(
      await style(card(page, "Hades").locator(part), "textDecorationLine"),
    ).toContain("line-through");
  await expect(total).toHaveText("€2.00");
  await expect(total).toHaveAttribute("title", "1 Checked Card not counted");
  await expect(header(page).locator(".count")).toHaveText("(2)");

  await page.getByRole("checkbox", { name: "Compact" }).check();
  expect(
    await style(card(page, "Hades").locator(".title"), "textDecorationLine"),
  ).toContain("line-through");
  await page.getByRole("checkbox", { name: "Compact" }).uncheck();

  // The two Compact toggles, then the check.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(badge).not.toBeChecked();
  await expect(total).toHaveText("€7.00");
  expect(await total.getAttribute("title")).toBeNull();
});

test("when every priced Card shown is Checked, the total is zero and says how many it leaves out", async ({
  page,
}) => {
  const total = header(page).locator(".total");
  // A Checked Card without a Price leaves the header without a total.
  await box(page, "Celeste").click();
  await expect(box(page, "Celeste")).toBeChecked();
  await expect(total).toHaveCount(0);
  await box(page, "Celeste").click();

  await price(page, "Hades", "5");
  await box(page, "Hades").click();
  await expect(total).toHaveText("€0.00");
  await expect(total).toHaveAttribute("title", "1 Checked Card not counted");

  // Only the Cards a search shows count.
  await price(page, "Celeste", "2");
  await expect(total).toHaveText("€2.00");
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await search.fill("Hades");
  await expect(total).toHaveText("€0.00");
  await search.fill("");
  await expect(total).toHaveText("€2.00");

  await box(page, "Celeste").click();
  await expect(total).toHaveText("€0.00");
  await expect(total).toHaveAttribute("title", "2 Checked Cards not counted");
  await page.getByRole("checkbox", { name: "Show prices" }).uncheck();
  await expect(total).toHaveCount(0);
});

test("Space checks and unchecks the focused Card, and a press on the box starts no drag", async ({
  page,
}) => {
  await card(page, "Celeste").focus();
  expect(
    await box(page, "Celeste").evaluate(
      (e) => getComputedStyle(e, "::after").content,
    ),
  ).toBe('""');
  await page.keyboard.press("Space");
  await expect(box(page, "Celeste")).toBeChecked();
  await page.keyboard.press("Space");
  await expect(box(page, "Celeste")).not.toBeChecked();

  // Two quick clicks check and uncheck, and don't open the editor.
  await box(page, "Celeste").dblclick();
  await expect(box(page, "Celeste")).not.toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await card(page, "Celeste").hover();
  const from = await box(page, "Celeste").boundingBox();
  const to = await card(page, "Hades").boundingBox();
  await page.mouse.move(from!.x + 3, from!.y + 3);
  await page.mouse.down();
  await page.mouse.move(to!.x + 10, to!.y + 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".card .title")).toHaveText(["Hades", "Celeste"]);
});

test("a Backup round trip keeps Checked, and the Markdown Export strikes it through", async ({
  page,
}) => {
  await card(page, "Hades").focus();
  await page.keyboard.press("Space");
  expect(await download(page, "Export board: Markdown")).toContain(
    "- ~~Hades~~",
  );
  await page.keyboard.press("Escape");
  const backup = await download(page, "Download backup");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+z");
  await expect(box(page, "Hades")).not.toBeChecked();

  await mainMenu(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(box(page, "Hades")).toBeChecked();
});

test("on a custom colour, a Checked Card's text sits halfway between the colour and its text colour", async ({
  page,
}) => {
  await card(page, "Hades").dblclick();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Custom colour").fill("#f0e68c");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await card(page, "Hades").focus();
  await page.keyboard.press("Space");
  // The highlight of a focused Card replaces its colours (§7.2).
  await card(page, "Hades").evaluate((element) => element.blur());

  const colour = await style(card(page, "Hades").locator(".title"), "color");
  // `color-mix()` computes to `color(srgb r g b)`, its parts from 0 to 1.
  const mixed = colour.match(/[\d.]+/g)!.map(Number);
  expect(colour).toContain("color(srgb");
  // Halfway to black, this light colour's text.
  [240, 230, 140].forEach((part, i) =>
    expect(mixed[i]).toBeCloseTo(part / 255 / 2, 2),
  );
});

test("a Checked Card that a Placed row finds keeps the accent outline", async ({
  page,
}) => {
  await card(page, "Hades").focus();
  await page.keyboard.press("Space");
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await page.locator(".items > .item").filter({ hasText: "Hades" }).click();
  await expect(card(page, "Hades")).toHaveClass(/found/);
  const [outline, accent] = await card(page, "Hades").evaluate((element) => {
    const probe = document.createElement("i");
    probe.style.color = "var(--color-accent)";
    document.body.append(probe);
    const colours = [
      getComputedStyle(element).outlineColor,
      getComputedStyle(probe).color,
    ];
    probe.remove();
    return colours;
  });
  expect(outline).toBe(accent);
});
