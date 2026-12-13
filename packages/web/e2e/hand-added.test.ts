import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of I13: hand-added links take their Type from the domain, films show no Price, and a bare
 * Letterboxd link says why (SPEC §5.5.1, §5.7.4, §7.3), with `/api/previews` mocked to know nothing.
 */

test.use({ locale: "en-US" });

const LETTERBOXD = "https://letterboxd.com/film/heat-1995/";
const STEAM = "https://store.steampowered.com/app/620/";
const OTHER = "https://store.example/plain";

async function mockServer(page: Page): Promise<void> {
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [url, { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
}

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });

async function addCard(page: Page, url: string): Promise<void> {
  await addBox(page).fill(url);
  await addBox(page).press("Enter");
  await addBox(page).blur();
}

test.beforeEach(async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Films");
  await name.press("Enter");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
});

test("a hand-added Letterboxd link is a film with no Manual price and a warning chip", async ({
  page,
}) => {
  await addCard(page, LETTERBOXD);
  const chip = card(page, "letterboxd.com").getByRole("img", {
    name: /Letterboxd page can't be read/,
  });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute(
    "title",
    "Letterboxd pages can't be read directly. Add the film to your watchlist and upload a new export to its Pile, or log it in your diary and refresh the diary Pile.",
  );
  await card(page, "letterboxd.com").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await expect(dialog.getByText("Manual price", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByText(/Letterboxd pages can't be read/),
  ).toBeVisible();
});

test("a hand-added Steam link is a game", async ({ page }) => {
  await addCard(page, STEAM);
  await card(page, "steampowered").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "game",
  );
  await expect(dialog.getByText("Manual price", { exact: true })).toBeVisible();
});

test("a stored Manual price stays hidden while the Item is a film", async ({
  page,
}) => {
  await addCard(page, OTHER);
  await card(page, "store.example").locator(".details").dblclick();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill("10");
  await dialog.getByRole("combobox", { name: "Currency" }).selectOption("EUR");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "store.example").locator(".price")).toHaveCount(1);

  await card(page, "store.example").locator(".details").dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("film");
  await expect(dialog.getByText("Manual price", { exact: true })).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "store.example").locator(".price")).toHaveCount(0);

  // The price is still stored: it shows again under another Type.
  await card(page, "store.example").locator(".details").dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("game");
  await expect(dialog.getByRole("textbox", { name: "Price" })).toHaveValue(
    "10.00",
  );
});
