import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of G4: Placed Items on screen (SPEC §3.4, §5.6.4, §7.2, §7.4). A Placed Pile row doesn't
 * drag and finds its Card, a Card with Duplicates says where they are, and a List's add box asks before
 * it would put a game on the Board twice. `/api/previews` is mocked to know nothing.
 *
 * Each test starts with a Board "Games" whose List "Wishlist" holds Hades and Tunic, a List "Next" with
 * no Cards, and a second Hades, a Duplicate, in My pile.
 */

const HADES = "https://store.example/hades";
const TUNIC = "https://store.example/tunic";
/** How a Card or a row without a preview titles a URL. */
const HADES_TITLE = "store.example/hades";
const TUNIC_TITLE = "store.example/tunic";

async function mockServer(page: Page): Promise<void> {
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [url, { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const rows = (page: Page) => panel(page).locator(".items > .item");
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cards = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card");
const cardTitles = (page: Page, title: string) =>
  cards(page, title).locator(".title");
const card = (page: Page, title: string) =>
  page.locator(".cards > .card").filter({ hasText: title });
const addBox = (page: Page, listTitle: string) =>
  page.getByRole("textbox", { name: `Add card to ${listTitle}` });
const myPileBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add to My pile" });
const question = (page: Page) => list(page, "Next").locator(".question");

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

/** Types lines into a List's add box and enters them. */
async function addLines(
  page: Page,
  listTitle: string,
  lines: readonly string[],
): Promise<void> {
  const box = addBox(page, listTitle);
  await box.fill(lines.join("\n"));
  await box.press("Enter");
}

/** Undo from the keyboard, with the focus out of any text field, where Ctrl+Z is the field's own. */
async function undo(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Control+z");
}

test.beforeEach(async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  await startOnBoard(page, "Games");
  await addList(page, "Wishlist");
  await addList(page, "Next");
  await addLines(page, "Wishlist", [HADES, TUNIC]);
  await addBox(page, "Wishlist").blur();
  await myPileBox(page).fill(HADES);
  await myPileBox(page).press("Enter");
  await myPileBox(page).blur();
  await expect(cardTitles(page, "Wishlist")).toHaveText([
    HADES_TITLE,
    TUNIC_TITLE,
  ]);
  // All three are Placed: two by their own Cards, the second Hades by its Duplicate's.
  await expect(rows(page)).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(rows(page)).toHaveCount(3);
});

test("a Placed row doesn't drag, and a click finds its Card until a click elsewhere or Esc", async ({
  page,
}) => {
  const duplicate = rows(page).nth(2);
  await expect(duplicate).toHaveClass(/placed/);
  await dragTo(page, duplicate, addBox(page, "Next"));
  await expect(cards(page, "Next")).toHaveCount(0);
  await expect(cardTitles(page, "Wishlist")).toHaveText([
    HADES_TITLE,
    TUNIC_TITLE,
  ]);

  // The second Hades has no Card: it finds its Duplicate's.
  await duplicate.click();
  await expect(card(page, HADES_TITLE)).toHaveClass(/found/);
  await expect(card(page, HADES_TITLE)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card(page, HADES_TITLE)).not.toHaveClass(/found/);

  await rows(page).nth(1).click();
  await expect(card(page, TUNIC_TITLE)).toHaveClass(/found/);
  await card(page, TUNIC_TITLE).click();
  await expect(card(page, TUNIC_TITLE)).toHaveClass(/found/);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(card(page, TUNIC_TITLE)).not.toHaveClass(/found/);

  // The title is the keyboard's way to it.
  await duplicate.getByRole("button", { name: /find its card/ }).press("Enter");
  await expect(card(page, HADES_TITLE)).toHaveClass(/found/);
});

test("a Card with a Duplicate says so on the mark of the Pile that holds both", async ({
  page,
}) => {
  const marks = card(page, HADES_TITLE).getByRole("img", {
    name: "In My pile (with a Duplicate)",
  });
  await expect(marks).toBeVisible();
  await expect(marks.locator(".mark")).toHaveAttribute(
    "title",
    "In My pile (with a Duplicate)",
  );
  await expect(
    card(page, TUNIC_TITLE).getByRole("img", { name: /Duplicates/ }),
  ).toHaveCount(0);
});

test("adding a game already on the Board asks; Keep it there leaves its Card", async ({
  page,
}) => {
  await addLines(page, "Next", [HADES, "Celeste"]);
  await expect(cardTitles(page, "Next")).toHaveText(["Celeste"]);
  await expect(question(page)).toContainText(
    `${HADES_TITLE} is already on this Board, in Wishlist.`,
  );
  await question(page).getByRole("button", { name: "Keep it there" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(cardTitles(page, "Wishlist")).toHaveText([
    HADES_TITLE,
    TUNIC_TITLE,
  ]);
  // The new Items are in My pile either way.
  await expect(rows(page)).toHaveCount(5);

  await undo(page);
  await expect(cards(page, "Next")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
});

test("undoing the add while it asks takes the question back too", async ({
  page,
}) => {
  await addLines(page, "Next", [HADES]);
  await expect(question(page)).toHaveCount(1);
  await undo(page);
  await expect(rows(page)).toHaveCount(3);
  await expect(question(page)).toHaveCount(0);
  await expect(cardTitles(page, "Wishlist")).toHaveText([
    HADES_TITLE,
    TUNIC_TITLE,
  ]);
});

test("Move it here moves the Card to where its line was, and undoes in two steps", async ({
  page,
}) => {
  await addLines(page, "Next", ["Celeste", HADES, "Dredge"]);
  await expect(cardTitles(page, "Next")).toHaveText(["Celeste", "Dredge"]);
  await question(page).getByRole("button", { name: "Move it here" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(cardTitles(page, "Next")).toHaveText([
    "Celeste",
    HADES_TITLE,
    "Dredge",
  ]);
  await expect(cardTitles(page, "Wishlist")).toHaveText([TUNIC_TITLE]);

  await undo(page);
  await expect(cardTitles(page, "Next")).toHaveText(["Celeste", "Dredge"]);
  await expect(cardTitles(page, "Wishlist")).toHaveText([
    HADES_TITLE,
    TUNIC_TITLE,
  ]);
  await undo(page);
  await expect(cards(page, "Next")).toHaveCount(0);
});

test("one question covers several lines, and Esc keeps them where they are", async ({
  page,
}) => {
  await addLines(page, "Next", [TUNIC, HADES]);
  await expect(question(page)).toContainText(
    "2 of these are already on this Board",
  );
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(cards(page, "Next")).toHaveCount(0);

  await addLines(page, "Next", [TUNIC, HADES]);
  await question(page).getByRole("button", { name: "Move it here" }).click();
  await expect(cardTitles(page, "Next")).toHaveText([TUNIC_TITLE, HADES_TITLE]);
  await expect(cards(page, "Wishlist")).toHaveCount(0);
});
