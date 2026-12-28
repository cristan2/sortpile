import { expect, test, type Locator, type Page } from "@playwright/test";
import { SEED_DEMO_QUERY } from "../src/dev/seed.ts";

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
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: /^Delete My first board/ }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);

  await undo(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "My first board",
  );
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
    await name.getByRole("button").tap();
    const field = page.getByRole("textbox", { name: "Board name" });
    await field.fill("Everything to play on long winter evenings");
    await field.press("Enter");

    for (const button of [undo(page), redo(page)]) {
      const { width, height } = await box(button);
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }

    const lock = page.getByRole("button", { name: "Lock board" });
    // Locked too: its button is the padlock alone there, so the name keeps its room.
    for (const locked of [false, true]) {
      if (locked) await lock.tap();
      await expect(lock).toHaveAttribute("aria-pressed", String(locked));
      const first = await box(undo(page));
      const second = await box(
        page.getByRole("searchbox", { name: "Search cards" }),
      );
      expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
      for (const part of [name, lock]) {
        const found = await box(part);
        expect(found.y + found.height).toBeLessThanOrEqual(second.y);
      }
      expect((await box(name)).width).toBeGreaterThan(100);
      const last = await box(
        page.getByRole("checkbox", { name: "Show prices" }),
      );
      expect(last.y).toBeLessThan(second.y + second.height);
      expect(last.x + last.width).toBeLessThanOrEqual(375);
    }
  });

  test("a tap undoes and redoes", async ({ page }) => {
    const compact = page.getByRole("checkbox", { name: "Compact" });
    await compact.tap();
    await expect(compact).toBeChecked();
    await undo(page).tap();
    await expect(compact).not.toBeChecked();
    await redo(page).tap();
    await expect(compact).toBeChecked();
  });
});
