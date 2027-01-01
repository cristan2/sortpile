import { expect, test, type Locator, type Page } from "@playwright/test";
import { COMPACT_CARD_PHONE_SCALE } from "../src/columnLayout.ts";
import {
  COLUMN_WIDTH_DEFAULT,
  COLUMN_WIDTH_PHONE_DEFAULT,
} from "../src/columnWidths.ts";
import { SEED_DEMO_QUERY } from "../src/dev/seed.ts";
import { touch } from "./pointer.ts";

/**
 * User flows of U18: the phone layout (SPEC §7.1, §7.2, §7.3), on the demo Board. It has the Lists "Play
 * next" and "Films for a rainy day", and its open Pile, "Steam wishlist", is taller than the screen.
 */

const PHONE = { width: 390, height: 780 };
const DESKTOP = { width: 1200, height: 800 };

test.use({ viewport: PHONE, hasTouch: true });

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const header = (page: Page, name: string) =>
  pile(page, name).locator("button.header");
const row = (page: Page, title: string) =>
  panel(page).locator(".items > .item").filter({ hasText: title });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const separator = (page: Page) =>
  page.getByRole("separator", { name: "Resize column Play next" });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("Not visible.");
  return found;
}

test.beforeEach(async ({ page }) => {
  // The demo needs no server, and a real one would look its made-up links up.
  // Only the server's own paths: the dev server serves core's `src/api/` too.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
  await page.goto(`/?${SEED_DEMO_QUERY}`);
  await expect(row(page, "Salt & Signal")).toBeVisible();
});

test("a Pile row shows its picture, title and Price under each other", async ({
  page,
}) => {
  const salt = row(page, "Salt & Signal");
  const whole = await box(salt);
  const image = await box(salt.locator("img"));
  const title = await box(salt.locator(".title"));
  const price = await box(salt.locator(".price"));
  expect(image.width).toBeGreaterThan(whole.width * 0.9);
  expect(title.y).toBeGreaterThanOrEqual(image.y + image.height);
  expect(price.y).toBeGreaterThanOrEqual(title.y + title.height);

  // At a desktop's size, live: one line again.
  await page.setViewportSize(DESKTOP);
  await expect
    .poll(async () => (await box(salt)).height)
    .toBeLessThan(image.height / 2);
});

test("the Piles scroll as one, and the open one closes from the middle of its Items", async ({
  page,
}) => {
  const items = pile(page, "Steam wishlist").locator(".items");
  expect(
    await items.evaluate((node) => node.scrollHeight - node.clientHeight),
  ).toBe(0);
  await expect(header(page, "Letterboxd watchlist")).not.toBeInViewport();

  await row(page, "Paper Dragons").scrollIntoViewIfNeeded();
  await expect(header(page, "My pile")).not.toBeInViewport();
  await header(page, "Steam wishlist").tap();
  await expect(items).toHaveCount(0);
  await expect(header(page, "My pile")).toBeInViewport();
  await expect(header(page, "Letterboxd watchlist")).toBeInViewport();
});

test("a Pile opened under a long open one stays in view", async ({ page }) => {
  await page.setViewportSize({ width: PHONE.width, height: 420 });
  // Scrolls down to it, past every Item of the open Pile.
  await header(page, "Letterboxd watchlist").tap();
  await expect(
    pile(page, "Letterboxd watchlist").locator(".items"),
  ).toHaveCount(1);
  // Its top, not only its header, which stays in view anywhere in it.
  await expect(
    page.getByRole("searchbox", { name: "Search Letterboxd watchlist" }),
  ).toBeInViewport();
});

test("Lists are narrower by default, and still resize", async ({ page }) => {
  const width = async () => (await box(list(page, "Play next"))).width;
  expect(await width()).toBe(COLUMN_WIDTH_PHONE_DEFAULT);

  await separator(page).press("ArrowRight");
  expect(await width()).toBe(COLUMN_WIDTH_PHONE_DEFAULT + 16);
  // A width the user set is the same on any screen; without one, each has its default.
  await page.setViewportSize(DESKTOP);
  expect(await width()).toBe(COLUMN_WIDTH_PHONE_DEFAULT + 16);
  await separator(page).dblclick();
  expect(await width()).toBe(COLUMN_WIDTH_DEFAULT);
  await page.setViewportSize(PHONE);
  await expect.poll(width).toBe(COLUMN_WIDTH_PHONE_DEFAULT);
});

test("a normal Card shows its parts under each other, beside its badge", async ({
  page,
}) => {
  const card = list(page, "Play next").locator(".card").first();
  const badge = await box(card.locator(".rank"));
  const parts = [];
  for (const part of [".image", ".title", ".details", ".price"])
    parts.push(await box(card.locator(part)));
  for (const [index, part] of parts.entries()) {
    expect(part.x).toBeGreaterThanOrEqual(badge.x + badge.width);
    const above = parts[index - 1];
    if (above !== undefined)
      expect(part.y).toBeGreaterThanOrEqual(above.y + above.height);
  }

  // At a desktop's size, live: the image is beside the title again.
  await page.setViewportSize(DESKTOP);
  await expect
    .poll(async () => (await box(card.locator(".title"))).y)
    .toBeLessThan(parts[0]!.y + parts[0]!.height);
});

test("compact Cards are taller than on a desktop", async ({ page }) => {
  const height = async () =>
    (await box(list(page, "Play next").locator(".card").first())).height;
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  const tall = await height();
  await page.setViewportSize(DESKTOP);
  await expect
    .poll(async () => tall / (await height()))
    .toBeCloseTo(COMPACT_CARD_PHONE_SCALE, 1);
});

test("a finger that rests on a Pile's name drags the Pile", async ({
  page,
}) => {
  const names = panel(page).locator(".pile .name");
  await expect(names.first()).toHaveText("My pile");
  const finger = await touch(page);
  await finger.slide(
    header(page, "Steam wishlist"),
    header(page, "My pile"),
    "before",
    600,
  );
  await expect(names.first()).toHaveText("Steam wishlist");
});

test("a finger that rests on a row's picture drags it to a List", async ({
  page,
}) => {
  const finger = await touch(page);
  const image = row(page, "Salt & Signal").locator("img");
  const first = list(page, "Play next").locator(".card").first();
  await finger.slide(image, first, "before", 600);
  await expect(cardTitles(page, "Play next").first()).toHaveText(
    "Salt & Signal",
  );
});
