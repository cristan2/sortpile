import { expect, type Worker } from "@playwright/test";
import { MY_PILE_ID } from "@sortpile/core";
import { badge, clickIcon, install, LAMP, SORTPILE, test } from "./browser.ts";
import { Popup } from "./popup.ts";

/** Makes My pile the default, so that a click asks nothing. */
async function withoutMenu(worker: Worker): Promise<void> {
  await worker.evaluate(
    (boardId) =>
      chrome.storage.local.set({ defaults: { boardId, listIds: {} } }),
    MY_PILE_ID,
  );
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toBe("");
}

test("a click saves the page to My pile of the open sortpile", async ({
  context,
  worker,
}) => {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  await expect(sortpile.locator("li.item")).toHaveCount(0);
  const shop = await context.newPage();
  await shop.goto(LAMP);
  await withoutMenu(worker);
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
  await withoutMenu(worker);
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
  await withoutMenu(worker);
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
    await withoutMenu(worker);
    await clickIcon(shop, worker);
    await expect.poll(() => badge(worker)).toBe("✓");
    await expect(
      sortpile.locator("li.item", { hasText: "Desk lamp" }),
    ).toBeVisible();
  });
});

test("the menu says when a page can't be saved, and before sortpile was ever open", async ({
  context,
  worker,
}) => {
  const page = await context.newPage();
  await page.goto("chrome://version");
  await clickIcon(page, worker);
  const refusal = await Popup.opened(context);
  await expect
    .poll(() => refusal.evaluate<string>("document.body.innerText"))
    .toContain("This page can't be saved");
  await refusal.evaluate("window.close()");
  await expect.poll(() => refusal.isOpen()).toBe(false);

  await page.goto(LAMP);
  await clickIcon(page, worker);
  const menu = await Popup.opened(context);
  await expect
    .poll(() => menu.buttons())
    .toEqual(["My pile", "Open sortpile", "Settings…"]);
});
