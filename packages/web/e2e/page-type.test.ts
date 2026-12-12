import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of I5: an Item's Type from its page's JSON-LD type, and the "Type?" chip (SPEC §5.5.1), with
 * `/api/previews` mocked. Each test starts with a Board with the List "Next".
 */

const MOVIE = "https://page.example/movie";
const RECIPE_A = "https://page.example/recipe-a";
const RECIPE_B = "https://page.example/recipe-b";
const NO_TYPE = "https://page.example/no-type";

const answer = (title: string, pageType?: string) => ({
  title,
  site: "Page",
  ...(pageType !== undefined && { pageType }),
  fetchedAt: Date.now(),
});
const answers: Record<string, unknown> = {
  [MOVIE]: answer("A movie", "Movie"),
  [RECIPE_A]: answer("Soup", "Recipe"),
  [RECIPE_B]: answer("Stew", "Recipe"),
  [NO_TYPE]: answer("Untyped"),
};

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
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [url, answers[url] ?? { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
});

test("a known page type gives the Type, and a page with no type or no match gets no chip", async ({
  page,
}) => {
  await addCard(page, MOVIE);
  await addCard(page, NO_TYPE);
  await expect(card(page, "A movie")).toBeVisible();
  await expect(card(page, "Untyped")).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Type\?/ })).toHaveCount(0);
  await card(page, "A movie").locator(".details").dblclick();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
});

test("an unknown page type shows the chip; choosing a Type removes it, types a second Item and is remembered", async ({
  page,
}) => {
  await addCard(page, RECIPE_A);
  await addCard(page, RECIPE_B);
  const chip = (text: string) =>
    card(page, text).getByRole("combobox", { name: /^Type\?/ });
  await expect(chip("Soup")).toBeVisible();
  await expect(chip("Stew")).toBeVisible();

  await chip("Soup").selectOption("other");
  await expect(page.getByRole("combobox", { name: /^Type\?/ })).toHaveCount(0);

  await card(page, "Stew").locator(".details").dblclick();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue(
    "other",
  );
  await page.getByRole("button", { name: "Cancel" }).click();

  // The mapping is remembered: a later page of the type needs no asking.
  answers[RECIPE_A] = answer("Soup", "Recipe");
  await page.reload();
  await expect(card(page, "Soup")).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Type\?/ })).toHaveCount(0);
});
