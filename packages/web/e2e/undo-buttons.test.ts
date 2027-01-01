import { expect, test, type Locator, type Page } from "@playwright/test";
import { SEED_DEMO_QUERY } from "../src/dev/seed.ts";
import { PHONE_MAX_WIDTH_PX } from "../src/phone.ts";
import { STARTER_LIST_TITLE } from "../src/names.ts";
import { boardPicker, lockSign, toggleLock } from "./start.ts";

/** User flows of U35: the Undo and Redo buttons of the top bar (SPEC §7.1, §9). */

const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true });
const redo = (page: Page) =>
  page.getByRole("button", { name: "Redo", exact: true });
const titles = (page: Page) => page.locator(".board .card .title");

async function addCard(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", { name: /^Add card/ });
  await box.fill(text);
  await box.press("Enter");
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("Not visible.");
  return found;
}

/** A dimmed button: Playwright counts one that is `aria-disabled` as disabled. */
async function expectDimmed(button: Locator): Promise<void> {
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).not.toHaveCSS("opacity", "1");
}

test("the buttons undo and redo, and keep the focus at either end", async ({
  page,
}) => {
  await page.goto("/");
  // A first run's starter Board is no undo step.
  await expectDimmed(undo(page));
  await expectDimmed(redo(page));
  await expect(undo(page)).toHaveAttribute("title", "Undo (Ctrl+Z)");
  await expect(redo(page)).toHaveAttribute("title", "Redo (Ctrl+Y)");

  await addCard(page, "Hades");
  await addCard(page, "Tunic");
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(redo(page)).toBeEnabled();
  await undo(page).click();
  await expect(titles(page)).toHaveCount(0);
  await expectDimmed(undo(page));
  await expect(undo(page)).toBeFocused();
  // With nothing to do, a press changes nothing. Forced, as Playwright waits for it to be enabled.
  await undo(page).click({ force: true });
  await page.keyboard.press("Enter");
  await expect(undo(page)).toBeFocused();

  await redo(page).click();
  await redo(page).click();
  await expect(titles(page)).toHaveText(["Hades", "Tunic"]);
  await expectDimmed(redo(page));
  await expect(redo(page)).toBeFocused();

  // The shortcuts still work with a button focused, on the same history.
  await page.keyboard.press("Control+z");
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(redo(page)).toBeEnabled();
});

test("deleting the last Board can be undone by the button", async ({
  page,
}) => {
  await page.goto("/");
  await boardPicker(page).click();
  await page.getByRole("button", { name: /^Delete My first board/ }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);

  await undo(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "My first board",
  );
});

test("on a locked Board the button unlocks it before it takes back what came before", async ({
  page,
}) => {
  await page.goto("/");
  await addCard(page, "Hades");
  await toggleLock(page);
  const sign = lockSign(page);
  await expect(sign).toBeVisible();

  await undo(page).click();
  await expect(sign).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Hades"]);
  await undo(page).click();
  await expect(titles(page)).toHaveCount(0);

  await redo(page).click();
  await redo(page).click();
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(sign).toBeVisible();
});

test("a press during a rename saves it first, then takes it back", async ({
  page,
}) => {
  await page.goto("/");
  const title = page.getByRole("heading", { level: 2 });
  await title.getByRole("button", { name: STARTER_LIST_TITLE }).click();
  await page.getByRole("textbox", { name: "List title" }).fill("Winter");
  // Dimmed until the press takes the focus from the field. Forced, as Playwright waits for it to be enabled.
  await expectDimmed(undo(page));
  await undo(page).click({ force: true });
  await expect(title).toContainText(STARTER_LIST_TITLE);
  await expectDimmed(undo(page));

  await redo(page).click();
  await expect(title).toHaveText("Winter");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    // The demo needs no server, and a real one would look its made-up links up.
    await page.route(
      (url) => url.pathname.startsWith("/api/"),
      (route) => route.abort(),
    );
    await page.goto(`/?${SEED_DEMO_QUERY}`);
  });

  test("the buttons fit a finger, and the bar keeps to two lines with a long Board name", async ({
    page,
  }) => {
    const name = page.getByRole("heading", { level: 1 });
    await boardPicker(page).tap();
    await page
      .getByRole("button", { name: /^Board settings: / })
      .first()
      .tap();
    const field = page.getByRole("dialog").getByLabel("Name", { exact: true });
    await field.fill("Everything to play on long winter evenings");
    await field.press("Enter");

    for (const button of [undo(page), redo(page)]) {
      const { width, height } = await box(button);
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }

    const sign = lockSign(page);
    // Locked too: its sign leaves the name room. And on wider phones,
    // where the search box must not take the name's room on the first line.
    for (const [width, locked] of [
      [360, false],
      [375, false],
      [375, true],
      [430, true],
    ] as const) {
      await page.setViewportSize({ width, height: 740 });
      if ((await sign.isVisible()) !== locked) await toggleLock(page);
      const first = await box(undo(page));
      const second = await box(
        page.getByRole("searchbox", { name: "Search cards" }),
      );
      expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
      const found = await box(name);
      expect(found.y + found.height).toBeLessThanOrEqual(second.y);
      // Only the name is cut: what follows it, the ▾ included, fits in the button.
      const [content, room] = await boardPicker(page)
        .locator(".trigger")
        .evaluate((node) => [node.scrollWidth, node.clientWidth]);
      expect(content).toBeLessThanOrEqual(room!);
      expect(found.x + found.width).toBeLessThanOrEqual(width);
      expect((await box(name)).width).toBeGreaterThan(100);
      const last = await box(
        page.getByRole("checkbox", { name: "Show prices" }),
      );
      expect(last.y).toBeLessThan(second.y + second.height);
      expect(last.x + last.width).toBeLessThanOrEqual(width);
    }

    // With a filter on, its button is wider, as it says how many fields it has.
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole("button", { name: "Filter Everything to play" }).tap();
    await page
      .getByRole("group", { name: "Filters", exact: true })
      .getByText("Include")
      .first()
      .tap();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: /^Filter Everything to play.*\(1\)$/ }),
    ).toBeVisible();
    const filtered = await box(
      page.getByRole("searchbox", { name: "Search cards" }),
    );
    const prices = await box(
      page.getByRole("checkbox", { name: "Show prices" }),
    );
    expect(prices.y).toBeLessThan(filtered.y + filtered.height);

    // The widest phone held upright has room for the search box too, and still for the name.
    await page.setViewportSize({ width: PHONE_MAX_WIDTH_PX, height: 740 });
    expect((await box(name)).width).toBeGreaterThan(100);
  });

  test("a tap undoes and redoes", async ({ page }) => {
    const compact = page.getByRole("checkbox", { name: "Compact view" });
    await compact.tap();
    await expect(compact).toBeChecked();
    await undo(page).tap();
    await expect(compact).not.toBeChecked();
    await redo(page).tap();
    await expect(compact).toBeChecked();
  });
});
