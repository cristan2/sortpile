import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of T8: previews on Cards and Pile rows (SPEC §5.1, §7.3), with `/api/previews` and the
 * images mocked. Each test starts with a Board with the List "Next".
 */

const HADES = "https://store.example/hades";
const CELESTE = "https://store.example/celeste";
const BROKEN = "https://store.example/broken-image";
const OTHER = "https://store.example/other";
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
  [OTHER]: { title: "Other page", site: "Store", fetchedAt: Date.now() },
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
/** How many Card faces were worked out so far (`devCounters.ts`). */
const cardRenders = (page: Page) =>
  page.evaluate(
    () =>
      (window as { __sortpileRenders?: Record<string, number> })
        .__sortpileRenders?.["card"] ?? 0,
  );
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
  await startOnBoard(page, "Games");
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
  // A background, not an `<img>` (T10).
  await expect(hades.locator("img")).toHaveCount(0);
  await expect(hades.locator(".image")).toHaveCSS(
    "background-image",
    `url("${IMAGE}")`,
  );

  await expect(card(page, "Celeste").locator(".image")).toHaveCount(0);
  await expect(card(page, "Celeste").locator(".facts")).toHaveText("Store");

  const missing = card(page, "nowhere.example/missing-page");
  await expect(missing.locator(".title")).toHaveText(
    "nowhere.example/missing-page",
  );
  await expect(missing.locator(".image")).toHaveCount(0);

  // The Items are in My pile too, placed, and My pile is open, so its rows show the same previews.
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const rows = page.locator(".items > .item .title");
  await expect(rows).toHaveText([
    "Hades",
    "Celeste",
    "nowhere.example/missing-page",
  ]);
  await expect(page.locator(".items > .item").first()).toHaveAttribute(
    "title",
    "Hades · Store · ★\u00a093",
  );
  await expect(page.locator(".items > .item img")).toHaveCount(1);
});

test("a broken image removes itself", async ({ page }) => {
  await addCards(page, [BROKEN]);
  const broken = card(page, "Broken image");
  await expect(broken.locator(".title")).toHaveText("Broken image");
  await expect(broken.locator(".image")).toHaveCount(0);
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

const nowhere = "nowhere.example/missing-page";
const edit = async (page: Page, text: string) => {
  await card(page, text).dblclick();
  return page.getByRole("dialog", { name: "Edit card" });
};

test("a failed preview shows the no-preview mark with the server's reason, and a good one does not", async ({
  page,
}) => {
  await addCards(page, [CELESTE, MISSING, "Just text"]);
  const mark = card(page, nowhere).getByRole("button", { name: /No preview/ });
  await expect(mark).toHaveAttribute("title", "The page could not be fetched.");
  await expect(card(page, "Celeste").locator(".nopreview")).toHaveCount(0);
  await expect(card(page, "Just text").locator(".nopreview")).toHaveCount(0);
  // A Pile row has no editor to open: its mark is a plain one.
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const rowMarks = page.locator(".items > .item .nopreview");
  await expect(rowMarks).toHaveCount(1);
  await expect(rowMarks).toHaveAttribute(
    "title",
    "The page could not be fetched.",
  );
  // The row's ✕, which shows on hover, doesn't cover it, and the whole row says why.
  await rowMarks.hover();
  expect(
    await rowMarks.evaluate((mark) => {
      const { x, y, width, height } = mark.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return top === mark;
    }),
  ).toBe(true);
  await expect(
    page.locator(".items > .item").filter({ hasText: nowhere }),
  ).toHaveAttribute("title", /\nNo preview: The page could not be fetched\.$/);
  // The mark opens the Item's editor.
  await mark.click();
  await expect(page.getByRole("dialog", { name: "Edit card" })).toBeVisible();
});

test("on a phone, a Pile row's no-preview mark is under its title", async ({
  page,
}) => {
  await addCards(page, [MISSING]);
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const row = page.locator(".items > .item").filter({ hasText: nowhere });
  await expect(row.locator(".nopreview")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 780 });
  await expect
    .poll(async () => {
      const title = await row.locator(".title").boundingBox();
      const mark = await row.locator(".nopreview").boundingBox();
      return (
        title !== null && mark !== null && mark.y >= title.y + title.height
      );
    })
    .toBe(true);
});

test("a failed preview re-renders no other Card", async ({ page }) => {
  await addCards(page, [HADES, CELESTE]);
  await expect(card(page, "Hades")).toHaveCount(1);
  await expect(card(page, "Celeste")).toHaveCount(1);
  const before = await cardRenders(page);
  await addCards(page, [MISSING]);
  await expect(card(page, nowhere).locator(".nopreview")).toBeVisible();
  // The new Card alone: once when it is added, once when its preview fails.
  expect(await cardRenders(page)).toBe(before + 2);
});

test("a custom Metadata URL brings a preview while the title still opens the Target URL, in one undoable edit", async ({
  page,
}) => {
  await addCards(page, [MISSING]);
  const editor = await edit(page, nowhere);
  await editor.getByRole("radio", { name: "Custom Metadata URL" }).check();
  const field = editor.getByRole("textbox", { name: "Custom Metadata URL" });
  await field.fill("not a url");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor.getByRole("alert")).toContainText("http");
  await field.fill(OTHER);
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);

  const other = card(page, "Other page");
  await expect(other.getByRole("link", { name: "Other page" })).toHaveAttribute(
    "href",
    MISSING,
  );
  await expect(other.locator(".nopreview")).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(card(page, nowhere).locator(".nopreview")).toHaveCount(1);
});

test("a manual preview wins, hides the mark, and clears", async ({ page }) => {
  await addCards(page, [MISSING]);
  let editor = await edit(page, nowhere);
  await editor.getByRole("textbox", { name: "Preview title" }).fill("Mine");
  await editor.getByRole("textbox", { name: "Preview image URL" }).fill(IMAGE);
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);
  const mine = card(page, "Mine");
  await expect(mine.getByRole("link", { name: "Mine" })).toHaveAttribute(
    "href",
    MISSING,
  );
  await expect(mine.locator(".nopreview")).toHaveCount(0);
  await expect(mine.locator(".image")).toHaveCSS(
    "background-image",
    `url("${IMAGE}")`,
  );

  editor = await edit(page, "Mine");
  await editor.getByRole("button", { name: "Clear manual preview" }).click();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);
  await expect(card(page, nowhere).locator(".nopreview")).toHaveCount(1);
  await expect(card(page, nowhere).locator(".image")).toHaveCount(0);
});
