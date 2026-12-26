import { expect, test, type Page, type Route } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of T6: adding a Steam wishlist (SPEC §6). The server's `/api/steam/*` answers are
 * routed in the page, so no test calls Steam or needs the server. The steamID64 is invented.
 */

const STEAM_ID = "76500000000000001";

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
const rows = (page: Page) => panel(page).locator(".items > .item");

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/steam/resolve?*", (route) =>
    json(route, { steamId: STEAM_ID, personaName: "Example Player" }),
  );
  await page.goto("/");
  await startOnBoard(page, "Games");
});

async function addWishlist(page: Page, profile: string) {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Kind" })).toHaveValue(
    "steam-wishlist",
  );
  await dialog.getByRole("textbox", { name: "Steam profile" }).fill(profile);
  await dialog.getByRole("button", { name: "Add source" }).click();
  return dialog;
}

test("a wishlist becomes a Pile of store pages in wishlist order, named after its persona", async ({
  page,
}) => {
  let asked = "";
  await page.route("**/api/steam/wishlist?*", (route) => {
    asked = new URL(route.request().url()).searchParams.get("steamId") ?? "";
    return json(route, {
      items: [
        { appid: 620, priority: 2, addedAt: 1_600_000_000_000 },
        { appid: 413150, priority: 0, addedAt: 1_610_000_000_000 },
        { appid: 1145350, priority: 1, addedAt: 1_720_000_000_000 },
      ],
    });
  });
  const dialog = await addWishlist(
    page,
    "https://steamcommunity.com/id/example-player/",
  );
  await expect(dialog).toHaveCount(0);
  expect(asked).toBe(STEAM_ID);
  await expect(
    pileHeader(page, "Steam wishlist: Example Player"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText("1145350");
  await expect(rows(page).nth(1)).toContainText("620");
  await expect(rows(page).nth(2)).toContainText("413150");

  // The settings show the steamID64 that was stored, not the URL that was typed.
  await page
    .getByRole("button", { name: "Pile menu: Steam wishlist: Example Player" })
    .click();
  await page.getByRole("button", { name: "Settings…" }).click();
  await expect(
    page.getByRole("dialog").getByRole("textbox", { name: "Steam profile" }),
  ).toHaveValue(STEAM_ID);
});

test("a private wishlist keeps the dialog open with Steam's reason", async ({
  page,
}) => {
  await page.route("**/api/steam/wishlist?*", (route) =>
    json(
      route,
      {
        error: "Steam shows no games on this wishlist: it is private or empty.",
      },
      404,
    ),
  );
  const dialog = await addWishlist(page, STEAM_ID);
  await expect(dialog.getByRole("alert")).toHaveText(
    "Steam shows no games on this wishlist: it is private or empty.",
  );
  await expect(
    panel(page).getByRole("button", { name: /^Steam wishlist/ }),
  ).toHaveCount(0);
});

test("a refresh of an emptied wishlist empties its Pile; one that fails leaves it", async ({
  page,
}) => {
  let answer: { body: unknown; status: number } = {
    body: { items: [{ appid: 620, priority: 1 }] },
    status: 200,
  };
  await page.route("**/api/steam/wishlist?*", (route) =>
    json(route, answer.body, answer.status),
  );
  await expect(await addWishlist(page, STEAM_ID)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  const refresh = page.getByRole("button", { name: "Refresh all" });

  answer = { body: { error: "It is private or empty." }, status: 404 };
  await refresh.click();
  await expect(panel(page)).toContainText("It is private or empty.");
  await expect(rows(page)).toHaveCount(1);

  answer = { body: { items: [] }, status: 200 };
  await refresh.click();
  await expect(rows(page)).toHaveCount(0);
  await expect(panel(page)).not.toContainText("It is private or empty.");
});
