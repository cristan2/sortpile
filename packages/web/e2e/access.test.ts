import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of D6 (SPEC §7.10): the signed-in Steam profile, the menu's row and the ended session.
 * `/api/session` and every 401 are answered here, so no test signs in. The steamID64s are invented.
 */

const STEAM_ID = "76500000000000001";
const FRIEND_ID = "76500000000000002";
const ENDED = { error: "Your session has ended. Sign in again." };

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const dialog = (page: Page) => page.getByRole("dialog");
const profile = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "Steam profile" });
const boards = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

const signedIn = (page: Page, body: unknown) =>
  page.route("**/api/session", (route) => route.fulfill({ json: body }));

/** Opens the app, on its first Board once it has one, after the access was answered. */
async function open(page: Page): Promise<void> {
  const answered = page.waitForResponse("**/api/session");
  await page.goto("/");
  await answered;
  await startOnBoard(page, "Games");
}

async function mockSteam(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/api/steam/resolve?*", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: { steamId: url.searchParams.get("profile") },
    });
  });
  await page.route("**/api/steam/wishlist?*", (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      json: { items: [{ appid: 620, priority: 0 }] },
    });
  });
  await page.route("**/api/steam/library?*", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { items: [{ appid: 413150 }] } });
  });
  await page.route("**/api/previews", (route) =>
    route.fulfill({ json: { previews: {} } }),
  );
  await page.route("**/api/catalog/match", (route) =>
    route.fulfill({ status: 500 }),
  );
  return asked;
}

test("a new Steam Source starts with the signed-in profile, which can be replaced", async ({
  page,
}) => {
  await signedIn(page, { access: "steam", steamId: STEAM_ID });
  const asked = await mockSteam(page);
  await open(page);
  const add = page.getByRole("button", { name: "+ Add pile…" });
  const submit = dialog(page).getByRole("button", { name: "Add pile" });
  const source = dialog(page).getByRole("combobox", { name: "Source" });

  await add.click();
  await source.selectOption("steam-wishlist");
  await expect(profile(page)).toHaveValue(STEAM_ID);
  await submit.click();
  await expect(dialog(page)).toHaveCount(0);

  await add.click();
  await source.selectOption("steam-library");
  await expect(profile(page)).toHaveValue(STEAM_ID);
  await submit.click();
  await expect(dialog(page)).toHaveCount(0);
  expect(asked.map((url) => new URL(url).searchParams.get("steamId"))).toEqual([
    STEAM_ID,
    STEAM_ID,
  ]);

  // A friend's public wishlist, whose settings keep the friend's id. Changing the kind keeps it too.
  await add.click();
  await source.selectOption("steam-wishlist");
  await expect(profile(page)).toHaveValue(STEAM_ID);
  await profile(page).fill(FRIEND_ID);
  await source.selectOption("steam-library");
  await expect(profile(page)).toHaveValue(FRIEND_ID);
  await source.selectOption("steam-wishlist");
  await submit.click();
  await expect(dialog(page)).toHaveCount(0);
  await page
    .getByRole("button", { name: `Pile menu: Steam wishlist: ${FRIEND_ID}` })
    .click();
  await page.getByRole("button", { name: "Settings…" }).click();
  await expect(profile(page)).toHaveValue(FRIEND_ID);
});

test("the main menu says how the person signed in", async ({ page }) => {
  for (const [body, text] of [
    [{ access: "steam", steamId: STEAM_ID }, "Signed in through Steam"],
    [{ access: "password" }, "Signed in with the password"],
  ] as const) {
    await page.unrouteAll();
    await signedIn(page, body);
    const answered = page.waitForResponse("**/api/session");
    await page.goto("/");
    await answered;
    await boards(page).click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(
      page.getByText("Signing out keeps your boards in this browser."),
    ).toBeVisible();
  }
});

test("nothing about signing in shows while access is open, or unknown", async ({
  page,
}) => {
  // The dev server has no API here, so the request fails.
  for (const answer of [{ json: { access: "open" } }, { status: 502 }]) {
    await page.unrouteAll();
    await page.route("**/api/session", (route) => route.fulfill(answer));
    const answered = page.waitForResponse("**/api/session");
    await page.goto("/");
    await answered;
    await boards(page).click();
    await expect(page.getByRole("button", { name: "About" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    await expect(page.getByText(/Signed in|session/)).toHaveCount(0);
  }
});

test("the app renders without waiting for the access", async ({ page }) => {
  await page.route("**/api/session", () => new Promise<void>(() => {}));
  await page.goto("/");
  await expect(boards(page)).toBeVisible();
});

test("an ended session is said once, stops the lookups and stores no error", async ({
  page,
}) => {
  await signedIn(page, { access: "password" });
  await mockSteam(page);
  await open(page);
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  await dialog(page)
    .getByRole("combobox", { name: "Source" })
    .selectOption("steam-wishlist");
  await profile(page).fill(STEAM_ID);
  await dialog(page).getByRole("button", { name: "Add pile" }).click();
  await expect(dialog(page)).toHaveCount(0);

  // From here on the server answers as to someone whose session has ended.
  const asked: string[] = [];
  await page.route(/\/api\/(?!session)/, (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 401, json: ENDED });
  });
  const refresh = async () => {
    await page
      .getByRole("button", { name: /^Pile menu: Steam wishlist/ })
      .click();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
  };
  const refused = page.waitForResponse("**/api/steam/wishlist?*");
  await refresh();
  await refused;
  const message = page.getByRole("alert");
  await expect(message).toHaveCount(1);
  await expect(message).toContainText("Your session has ended");
  await expect(
    message.getByRole("link", { name: "Sign in again" }),
  ).toHaveAttribute("href", "/");

  // The menu no longer says the person is signed in.
  await boards(page).click();
  await expect(page.getByRole("button", { name: "About" })).toBeVisible();
  await expect(page.getByText(/Signed in/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Adding Items by hand and dragging still work, with no preview asked for.
  asked.length = 0;
  const add = page.getByRole("textbox", { name: /Add to My pile/ });
  await panel(page)
    .getByRole("button", { name: /^My pile/ })
    .click();
  await add.fill("https://store.example/hades");
  await add.press("Enter");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  const list = page.locator(".list").filter({ hasText: "Next" });
  await dragTo(
    page,
    panel(page).locator(".items > .item").first(),
    list.locator(".cards"),
  );
  await expect(list.locator("[data-card-id]")).toHaveCount(1);
  expect(asked).toEqual([]);

  // A later refresh says nothing more.
  await panel(page)
    .getByRole("button", { name: /^Steam wishlist/ })
    .click();
  const again = page.waitForResponse("**/api/steam/wishlist?*");
  await refresh();
  await again;
  await expect(message).toHaveCount(1);
  await expect(panel(page).getByText(/session|could not/i)).toHaveCount(0);
  await page.reload();
  await expect(panel(page).getByText(/session|could not/i)).toHaveCount(0);
  await expect(page.getByLabel(/^No preview/)).toHaveCount(0);
});
