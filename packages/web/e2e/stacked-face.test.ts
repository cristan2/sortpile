import { expect, test, type Locator, type Page } from "@playwright/test";
import { COLUMN_WIDTH_MIN } from "../src/columnWidths.ts";
import { SEED_DEMO_QUERY } from "../src/dev/seed.ts";
import {
  COLUMN_STACKED_MAX_WIDTH,
  PILES_STACKED_MAX_WIDTH,
} from "../src/stackedFace.ts";

/**
 * User flows of U32: at a desktop's size, a narrow Column or Piles panel stacks its Cards or rows (SPEC
 * §7.1, §7.2, §7.3), on the demo Board.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const row = (page: Page) =>
  panel(page).locator(".items > .item").filter({ hasText: "Salt & Signal" });
const card = (page: Page, list = "Play next") =>
  page
    .getByRole("region", { name: list, exact: true })
    .locator(".card")
    .first();
const columnEdge = (page: Page) =>
  page.getByRole("separator", { name: "Resize column Play next" });
const panelEdge = (page: Page) =>
  page.getByRole("separator", { name: "Resize piles panel" });
const ghost = (page: Page) => page.locator(".drag-ghost");

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("Not visible.");
  return found;
}

/** Whether a Card's or a row's title is under its picture, rather than beside it. */
async function isStacked(face: Locator): Promise<boolean> {
  const image = await box(face.locator(".image"));
  const title = await box(face.locator(".title"));
  return title.y >= image.y + image.height;
}

/** Drags an edge until what it resizes is `width` pixels wide. */
async function resizeTo(
  page: Page,
  edge: Locator,
  width: number,
): Promise<void> {
  const from = await box(edge);
  const resized = await box(edge.locator(".."));
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(resized.x + width, y);
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", String(width));
}

/** Picks a Card or a row up by its corner and holds it a little way off. */
async function pickUp(page: Page, face: Locator): Promise<void> {
  const { x, y, width, height } = await box(face);
  // Its bottom right corner: clear of the badge, the link and the picture.
  await page.mouse.move(x + width - 4, y + height - 4);
  await page.mouse.down();
  await page.mouse.move(x + width + 20, y + height + 20, { steps: 4 });
  await expect(ghost(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // The demo needs no server, and a real one would look its made-up links up.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
  await page.goto(`/?${SEED_DEMO_QUERY}`);
  await expect(row(page)).toBeVisible();
});

test("a narrow Column stacks its Cards, and only its own", async ({ page }) => {
  expect(await isStacked(card(page))).toBe(false);
  await resizeTo(page, columnEdge(page), COLUMN_STACKED_MAX_WIDTH);
  expect(await isStacked(card(page))).toBe(true);
  expect(await isStacked(card(page, "Films for a rainy day"))).toBe(false);
  expect(await isStacked(row(page))).toBe(false);

  await resizeTo(page, columnEdge(page), COLUMN_STACKED_MAX_WIDTH + 1);
  expect(await isStacked(card(page))).toBe(false);
});

test("a narrow Piles panel stacks its rows, and not the Cards", async ({
  page,
}) => {
  expect(await isStacked(row(page))).toBe(false);
  await resizeTo(page, panelEdge(page), PILES_STACKED_MAX_WIDTH);
  expect(await isStacked(row(page))).toBe(true);
  expect(await isStacked(card(page))).toBe(false);
  // The open Pile still scrolls by itself: one scroll for all is a phone's.
  await expect(panel(page).locator(".all")).toHaveCSS("display", "contents");

  await resizeTo(page, panelEdge(page), PILES_STACKED_MAX_WIDTH + 1);
  expect(await isStacked(row(page))).toBe(false);
});

test("a dragged Card's ghost keeps the face of its Column", async ({
  page,
}) => {
  await pickUp(page, card(page));
  expect(await isStacked(ghost(page))).toBe(false);
  await page.keyboard.press("Escape");
  await page.mouse.up();

  await columnEdge(page).press("Home");
  await pickUp(page, card(page));
  expect(await isStacked(ghost(page))).toBe(true);
  expect((await box(ghost(page))).height).toBeCloseTo(
    (await box(card(page))).height,
    0,
  );
});

test("a dragged Pile row's ghost keeps the face of the panel", async ({
  page,
}) => {
  await panelEdge(page).press("Home");
  await pickUp(page, row(page));
  expect(await isStacked(ghost(page))).toBe(true);
  expect((await box(ghost(page))).height).toBeCloseTo(
    (await box(row(page))).height,
    0,
  );
});

test("a compact Card in a narrow Column stays on one line", async ({
  page,
}) => {
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  const { height } = await box(card(page));
  await columnEdge(page).press("Home");
  await expect(columnEdge(page)).toHaveAttribute(
    "aria-valuenow",
    String(COLUMN_WIDTH_MIN),
  );
  expect((await box(card(page))).height).toBe(height);
});
