import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of U23: a List's add box suggests the Items of every Pile (SPEC §7.4). Each test starts
 * with a Board "Games" with empty Lists "One" and "Two", Doom 2 and Chess in My pile, and Doom 3 and Go
 * in the Pile "Wishlist".
 */

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const addBox = (page: Page, title: string) =>
  page.getByRole("textbox", { name: `Add card to ${title}` });
const dropdown = (page: Page) =>
  page.getByRole("listbox", { name: "Items in your Piles" });
const options = (page: Page) => dropdown(page).getByRole("option");
const itemCount = (page: Page, pile: string) =>
  page
    .getByRole("complementary", { name: "Piles" })
    .locator(".header-row", { hasText: pile });

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

async function addSource(
  page: Page,
  name: string,
  titles: string[],
): Promise<void> {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill(titles.join("\n"));
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await addList(page, "One");
  await addList(page, "Two");
  const myPile = page.getByRole("textbox", { name: "Add to My pile" });
  await myPile.fill("Doom 2\nChess");
  await myPile.press("Enter");
  await addSource(page, "Wishlist", ["Doom 3", "Go"]);
});

test("typing finds Items in every Pile, and a click puts one on the List, with no new Item", async ({
  page,
}) => {
  await addBox(page, "One").pressSequentially("doom");
  await expect(options(page)).toHaveText(["Doom 2", "Doom 3"]);
  await expect(dropdown(page).getByRole("group")).toHaveCount(2);
  await expect(
    dropdown(page).getByRole("group", { name: "Wishlist" }),
  ).toContainText("Doom 3");

  await options(page).filter({ hasText: "Doom 3" }).click();
  await expect(cardTitles(page, "One")).toHaveText(["Doom 3"]);
  await expect(dropdown(page)).toHaveCount(0);
  await expect(addBox(page, "One")).toHaveValue("");
  await expect(addBox(page, "One")).toBeFocused();
  // My pile, where a typed Item would have gone, still holds its two.
  await expect(itemCount(page, "My pile")).toContainText("(2)");

  await addBox(page, "One").blur();
  await page.keyboard.press("Control+z");
  await expect(cardTitles(page, "One")).toHaveCount(0);
});

test("↓ and ↑ select a suggestion for Enter; with none selected, Enter adds the text", async ({
  page,
}) => {
  const box = addBox(page, "One");
  await box.fill("doom");
  await expect(options(page)).toHaveCount(2);
  await box.press("Enter");
  await expect(cardTitles(page, "One")).toHaveText(["doom"]);

  await box.fill("doom ");
  await box.press("ArrowDown");
  await expect(options(page).first()).toHaveAttribute("aria-selected", "true");
  await box.press("ArrowUp");
  await expect(dropdown(page).locator("[aria-selected=true]")).toHaveCount(0);
  // Up from none wraps to the last.
  await box.press("ArrowUp");
  await expect(options(page).last()).toHaveAttribute("aria-selected", "true");
  await expect(box).toHaveAttribute(
    "aria-activedescendant",
    (await options(page).last().getAttribute("id"))!,
  );
  await box.press("Enter");
  await expect(cardTitles(page, "One")).toHaveText(["doom", "Doom 3"]);
});

test("Ctrl+Enter on a suggestion opens its new Card's editor", async ({
  page,
}) => {
  const box = addBox(page, "One");
  await box.fill("chess");
  await box.press("ArrowDown");
  await box.press("Control+Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cardTitles(page, "One")).toHaveText(["Chess"]);
  await expect(box).toBeFocused();
});

test("Esc closes the suggestions first, then empties the box", async ({
  page,
}) => {
  const box = addBox(page, "One");
  await box.fill("doom");
  await expect(dropdown(page)).toBeVisible();
  await box.press("Escape");
  await expect(dropdown(page)).toHaveCount(0);
  await expect(box).toHaveValue("doom");
  await expect(box).toBeFocused();
  await box.pressSequentially(" 2");
  await expect(options(page)).toHaveText(["Doom 2"]);
  await box.press("Escape");
  await box.press("Escape");
  await expect(box).toHaveValue("");
});

test("links, several lines, My pile's box and a box without the focus suggest nothing", async ({
  page,
}) => {
  const box = addBox(page, "One");
  await box.fill("doom");
  await expect(dropdown(page)).toBeVisible();
  await box.fill("doom\n");
  await expect(dropdown(page)).toHaveCount(0);
  await box.fill("doom");
  await expect(dropdown(page)).toBeVisible();
  await box.fill("https://example.com/doom");
  await expect(dropdown(page)).toHaveCount(0);
  await box.fill("doom");
  await expect(dropdown(page)).toBeVisible();
  await box.blur();
  await expect(dropdown(page)).toHaveCount(0);

  await page.getByRole("button", { name: /^My pile/ }).click();
  await page.getByRole("textbox", { name: "Add to My pile" }).fill("doom");
  await expect(dropdown(page)).toHaveCount(0);
});

test("a Placed Item names its List, and picking it asks before it moves", async ({
  page,
}) => {
  await addBox(page, "One").fill("doom 3");
  await options(page).click();
  await expect(cardTitles(page, "One")).toHaveText(["Doom 3"]);

  await addBox(page, "Two").fill("doom 3");
  await expect(options(page)).toHaveText(/Doom 3\s*in One/);
  await options(page).click();
  const question = list(page, "Two").locator(".question");
  await expect(question).toContainText(
    "Doom 3 is already on this Board, in One.",
  );
  await expect(cardTitles(page, "Two")).toHaveCount(0);
  await question.getByRole("button", { name: "Move it here" }).click();
  await expect(cardTitles(page, "Two")).toHaveText(["Doom 3"]);
  await expect(cardTitles(page, "One")).toHaveCount(0);
});

test("the suggestions of a List at the window's bottom open whole, above its box", async ({
  page,
}) => {
  await addSource(
    page,
    "Many",
    Array.from({ length: 60 }, (_, i) => `Quake ${i + 1}`),
  );
  const box = addBox(page, "One");
  await box.fill(Array.from({ length: 60 }, (_, i) => `Card ${i}`).join("\n"));
  await box.press("Enter");
  await expect(cardTitles(page, "One")).toHaveCount(60);
  await box.fill("quake");
  await expect(options(page)).toHaveCount(50);
  await expect(page.getByText("Only the first 50 show.")).toBeAttached();
  const popover = (await page.locator(".suggestions").boundingBox())!;
  const boxTop = (await box.boundingBox())!.y;
  expect(popover.y).toBeGreaterThanOrEqual(0);
  expect(popover.y + popover.height).toBeLessThanOrEqual(boxTop);
  expect(popover.height).toBeGreaterThan(100);

  // The selected one is scrolled into view.
  await box.press("ArrowUp");
  await expect(options(page).last()).toBeInViewport();
});

test("another search starts at the top of its suggestions", async ({
  page,
}) => {
  await addSource(
    page,
    "Many",
    Array.from({ length: 60 }, (_, i) => `Quake ${i + 1}`),
  );
  const box = addBox(page, "One");
  await box.fill("quak");
  await box.press("ArrowUp");
  await expect(options(page).last()).toBeInViewport();
  await box.pressSequentially("e");
  await expect(options(page)).toHaveCount(50);
  await expect(options(page).first()).toBeInViewport();
});

test("on a phone, the suggestions of a List partly out of the window show whole", async ({
  page,
}) => {
  const phone = { width: 390, height: 780 };
  await page.setViewportSize(phone);
  // The open Piles panel leaves the Board only a strip.
  const box = addBox(page, "One");
  await box.focus();
  await box.evaluate((element) => {
    for (let at = element.parentElement; at !== null; at = at.parentElement)
      at.scrollLeft = 0;
  });
  await box.pressSequentially("doom");
  await expect(options(page)).toHaveCount(2);
  const boxPlace = (await box.boundingBox())!;
  expect(boxPlace.x + boxPlace.width).toBeGreaterThan(phone.width);
  const popover = (await page.locator(".suggestions").boundingBox())!;
  expect(popover.x).toBeGreaterThanOrEqual(0);
  expect(popover.x + popover.width).toBeLessThanOrEqual(phone.width);
  await page.screenshot({});
});
