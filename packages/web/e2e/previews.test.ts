import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of T8: previews on Cards and Pile rows (SPEC §5.1, §7.3), with `/api/previews` and the
 * images mocked. Each test starts with a Board with the List "Next".
 */

const HADES = "https://store.example/hades";
const CELESTE = "https://store.example/celeste";
const BROKEN = "https://store.example/broken-image";
const MISSING = "https://nowhere.example/missing-page";

const IMAGE = "https://images.example/hades.png";
const BROKEN_IMAGE = "https://images.example/gone.png";

/** A 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** What the mocked server answers for each URL. */
const answers: Record<string, unknown> = {
  [HADES]: {
    title: "Hades",
    site: "Store",
    imageUrl: IMAGE,
    rating: 93,
    ratingLabel: "Overwhelmingly Positive",
    fetchedAt: Date.now(),
    providerTags: ["Roguelike"],
  },
  [CELESTE]: { title: "Celeste", site: "Store", fetchedAt: Date.now() },
  [BROKEN]: {
    title: "Broken image",
    site: "Store",
    imageUrl: BROKEN_IMAGE,
    fetchedAt: Date.now(),
  },
  [MISSING]: { error: "The page could not be fetched." },
};

/** Mocks the server and the images, and returns the URLs of each previews request. */
async function mockServer(page: Page): Promise<string[][]> {
  const requests: string[][] = [];
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    requests.push(urls);
    const previews = Object.fromEntries(
      urls.map((url) => [url, answers[url] ?? { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
  await page.route(IMAGE, (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  await page.route(BROKEN_IMAGE, (route) => route.fulfill({ status: 404 }));
  return requests;
}

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });

async function addCards(page: Page, urls: readonly string[]): Promise<void> {
  for (const url of urls) {
    await addBox(page).fill(url);
    await addBox(page).press("Enter");
  }
  await addBox(page).blur();
}

let requests: string[][];

test.beforeEach(async ({ page }) => {
  requests = await mockServer(page);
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

test("Cards show the fetched title, site, rating and image, and a failing URL keeps its URL face", async ({
  page,
}) => {
  await addCards(page, [HADES, CELESTE, MISSING]);

  const hades = card(page, "Hades");
  await expect(hades.getByRole("link", { name: "Hades" })).toHaveAttribute(
    "href",
    HADES,
  );
  const facts = hades.locator(".facts");
  await expect(facts).toHaveText("Store · ★ 93");
  await expect(facts).toHaveAttribute("title", "Overwhelmingly Positive");
  const image = hades.locator("img");
  await expect(image).toHaveAttribute("src", IMAGE);
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect(image).toHaveAttribute("decoding", "async");
  await expect
    .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBe(1);

  await expect(card(page, "Celeste").locator("img")).toHaveCount(0);
  await expect(card(page, "Celeste").locator(".facts")).toHaveText("Store");

  const missing = card(page, "nowhere.example/missing-page");
  await expect(missing.locator(".title")).toHaveText(
    "nowhere.example/missing-page",
  );
  await expect(missing.locator("img")).toHaveCount(0);

  // The Items are in My pile too, placed, and its rows show the same previews.
  await page.getByRole("button", { name: /^My pile/ }).click();
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const rows = page.locator(".items > .item .title");
  await expect(rows).toHaveText([
    "Hades",
    "Celeste",
    "nowhere.example/missing-page",
  ]);
  await expect(rows.first()).toHaveAttribute("title", "Hades · Store · ★ 93");
  await expect(page.locator(".items > .item img")).toHaveCount(1);
});

test("a broken image removes itself", async ({ page }) => {
  await addCards(page, [BROKEN]);
  const broken = card(page, "Broken image");
  await expect(broken.locator(".title")).toHaveText("Broken image");
  await expect(broken.locator("img")).toHaveCount(0);
});

test("previews are kept with the Items, so a reload asks only for the failed URL", async ({
  page,
}) => {
  await addCards(page, [HADES, MISSING]);
  await expect(card(page, "Hades")).toBeVisible();
  expect(requests.flat().sort()).toEqual([HADES, MISSING].sort());

  requests.length = 0;
  await page.reload();
  await expect(card(page, "Hades").locator(".facts")).toHaveText(
    "Store · ★ 93",
  );
  await expect.poll(() => requests).toEqual([[MISSING]]);
});

test("undo of an add and redo keep the preview without asking again", async ({
  page,
}) => {
  await addCards(page, [CELESTE]);
  await expect(card(page, "Celeste")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".cards > .card")).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(card(page, "Celeste")).toBeVisible();
  expect(requests).toEqual([[CELESTE]]);
});
