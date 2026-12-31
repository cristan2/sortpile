import { expect } from "@playwright/test";
import { badge, clickIcon, install, LAMP, SORTPILE, test } from "./browser.ts";

test("a click saves the page to My pile of the open sortpile", async ({
  context,
  worker,
}) => {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  await expect(sortpile.locator("li.item")).toHaveCount(0);
  const shop = await context.newPage();
  await shop.goto(LAMP);
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect.poll(() => badge(worker)).toBe("");

  const row = sortpile.locator("li.item", { hasText: "Desk lamp" });
  await expect(row).toContainText("39.99");
});

test("a click with no sortpile open says that the page isn't saved", async ({
  context,
  worker,
}) => {
  const shop = await context.newPage();
  await shop.goto(LAMP);
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✕");
});

test("a page whose address isn't http(s) can't be saved", async ({
  context,
  worker,
}) => {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  const page = await context.newPage();
  await page.goto("chrome://version");
  await clickIcon(page, worker);
  await expect.poll(() => badge(worker)).toBe("✕");
  await expect(sortpile.locator("li.item")).toHaveCount(0);
});

test.describe("with sortpile open before the extension is installed", () => {
  test.use({ installed: false });

  test("a click saves the page there", async ({ context }) => {
    const sortpile = await context.newPage();
    await sortpile.goto(SORTPILE);
    const worker = await install(context);
    const shop = await context.newPage();
    await shop.goto(LAMP);
    await clickIcon(shop, worker);
    await expect.poll(() => badge(worker)).toBe("✓");
    await expect(
      sortpile.locator("li.item", { hasText: "Desk lamp" }),
    ).toBeVisible();
  });
});
