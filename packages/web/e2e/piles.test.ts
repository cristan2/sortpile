import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of B6: the Piles panel and My pile (SPEC §4.6, §7.2, §8.4), and of B10: deleting an Item
 * from its Card (§3.3, §7.5). Each test starts with a Board
 * with the Lists "One" and "Two", and Alpha and Bravo in My pile.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const header = (page: Page) =>
  panel(page).getByRole("button", { name: /^My pile/ });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add to My pile" });
/** The rows, without the drag ghost, which is a copy outside the panel. */
const rows = (page: Page) => panel(page).locator(".items > .item");
const rowTitles = (page: Page) => rows(page).locator(".title");
const row = (page: Page, title: string) =>
  rows(page).filter({ hasText: title });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const dropOnto = (page: Page, item: string, listTitle: string) =>
  dragTo(page, row(page, item), list(page, listTitle).getByRole("textbox"));
const showPlaced = (page: Page) =>
  page.getByRole("checkbox", { name: "Show placed" });

async function addList(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill(title);
  await field.press("Enter");
  await field.press("Escape");
}

async function deleteItem(page: Page, title: string): Promise<void> {
  await row(page, title).hover();
  await row(page, title).getByRole("button", { name: "Delete item" }).click();
}

/** Switches Boards from the main menu. */
async function openBoard(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/**
 * Gives Alpha a Card on two Boards, each between or above others, and leaves the first Board open with
 * "show placed" on.
 */
async function placeOnTwoBoards(page: Page): Promise<void> {
  const addCard = async (listTitle: string, title: string) => {
    const field = list(page, listTitle).getByRole("textbox");
    await field.fill(title);
    await field.press("Enter");
    await field.blur();
  };
  await addCard("One", "Charlie");
  await dropOnto(page, "Alpha", "One");
  await addCard("One", "Delta");

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByRole("textbox", { name: "New board name" }).fill("Later");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await addList(page, "Three");
  await dropOnto(page, "Alpha", "Three");
  await addCard("Three", "Echo");

  await openBoard(page, "Games");
  await showPlaced(page).check();
  await expectAlphaEverywhere(page);
}

async function expectAlphaEverywhere(page: Page): Promise<void> {
  await expect(cardTitles(page, "One")).toHaveText([
    "Charlie",
    "Alpha",
    "Delta",
  ]);
  await expect(row(page, "Alpha")).toHaveCount(1);
  await openBoard(page, "Later");
  await expect(cardTitles(page, "Three")).toHaveText(["Alpha", "Echo"]);
  await openBoard(page, "Games");
}

async function expectAlphaNowhere(page: Page): Promise<void> {
  await expect(cardTitles(page, "One")).toHaveText(["Charlie", "Delta"]);
  await expect(row(page, "Alpha")).toHaveCount(0);
  await openBoard(page, "Later");
  await expect(cardTitles(page, "Three")).toHaveText(["Echo"]);
  await openBoard(page, "Games");
}

const card = (page: Page, title: string) =>
  page.locator(".cards > .card").filter({ hasText: title });
const deleteControl = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: "Move to Pile" });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await addList(page, "One");
  await addList(page, "Two");
  for (const title of ["Alpha", "Bravo"]) {
    await addBox(page).fill(title);
    await addBox(page).press("Enter");
  }
  await addBox(page).blur();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
});

test("adds Items with no Card; a placed one leaves the panel and comes back when its Card goes", async ({
  page,
}) => {
  await expect(page.locator(".card")).toHaveCount(0);
  await expect(header(page)).toContainText("2 items · 2 unplaced");

  await dropOnto(page, "Alpha", "One");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
  await expect(header(page)).toContainText("2 items · 1 unplaced");

  await list(page, "One").getByRole("button", { name: "Move to Pile" }).click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(header(page)).toContainText("2 items · 2 unplaced");
});

test("placing one copy of an Item hides its Duplicates in every Pile, and deleting its Card shows them again", async ({
  page,
}) => {
  // Previews know nothing, so the rows show the bare URL (§5.1).
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [url, { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
  const url = "https://store.example/hades";
  await addBox(page).fill(`${url}?utm_source=mail`);
  await addBox(page).press("Enter");
  await addBox(page).blur();
  await expect(header(page)).toContainText("3 items · 3 unplaced");

  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill(`${url}\nCharlie`);
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  const wishlist = panel(page).getByRole("button", { name: /^Wishlist/ });
  await expect(wishlist).toContainText("2 items · 2 unplaced");

  await dropOnto(page, "store.example/hades", "One");
  await expect(cardTitles(page, "One")).toHaveText(["store.example/hades"]);
  await expect(wishlist).toContainText("2 items · 1 unplaced");
  await expect(rowTitles(page)).toHaveText(["Charlie"]);
  await header(page).click();
  await expect(header(page)).toContainText("3 items · 2 unplaced");
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);

  await list(page, "One").getByRole("button", { name: "Move to Pile" }).click();
  await expect(header(page)).toContainText("3 items · 3 unplaced");
  await expect(rowTitles(page)).toHaveText([
    "Alpha",
    "Bravo",
    "store.example/hades",
  ]);
});

test("shows placed Items dimmed on demand, and a placed one doesn't drag", async ({
  page,
}) => {
  await dropOnto(page, "Alpha", "One");
  await expect(rowTitles(page)).toHaveText(["Bravo"]);

  await showPlaced(page).check();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  await expect(row(page, "Alpha")).toHaveClass(/placed/);
  await expect(row(page, "Bravo")).not.toHaveClass(/placed/);

  // A placed row starts no drag (§8.4): its Card stays where it is.
  await dropOnto(page, "Alpha", "Two");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(cardTitles(page, "Two")).toHaveText([]);

  await showPlaced(page).uncheck();
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
});

test("deletes an Item, asking first when it has Cards, and undoes it", async ({
  page,
}) => {
  await deleteItem(page, "Bravo");
  await expect(rowTitles(page)).toHaveText(["Alpha"]);

  await dropOnto(page, "Alpha", "One");
  await showPlaced(page).check();
  await deleteItem(page, "Alpha");
  await expect(panel(page)).toContainText("Also removes 1 Card");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);

  await deleteItem(page, "Alpha");
  await page.keyboard.press("Escape");
  await expect(panel(page)).not.toContainText("Also removes");

  await deleteItem(page, "Alpha");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText([]);

  await page.keyboard.press("Control+z");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
});

test("collapses the panel, and a reload keeps it collapsed and the order of a paste", async ({
  page,
}) => {
  await addBox(page).fill("Charlie\nDelta\nEcho");
  await addBox(page).press("Enter");
  const all = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
  await expect(rowTitles(page)).toHaveText(all);

  await showPlaced(page).check();
  await page
    .getByRole("button", { name: "Piles", exact: true, expanded: true })
    .click();
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  await page
    .getByRole("button", { name: "Piles", exact: true, expanded: false })
    .click();
  // Off by default (§7.2).
  await expect(showPlaced(page)).not.toBeChecked();
  await expect(rowTitles(page)).toHaveText(all);
});

test("Ctrl+click on a Card's < control deletes its Item everywhere, and undoes it", async ({
  page,
}) => {
  await placeOnTwoBoards(page);
  await expect(deleteControl(page, "Alpha")).toHaveAttribute(
    "title",
    "Move to Pile (Ctrl+click: delete the Item from every Board and Pile)",
  );
  await deleteControl(page, "Alpha").click({ modifiers: ["Control"] });
  // The next Card takes the focus, and nothing asks first.
  await expect(card(page, "Delta")).toBeFocused();
  await expectAlphaNowhere(page);

  await page.keyboard.press("Control+z");
  await expectAlphaEverywhere(page);
});

test("Ctrl+Delete on a focused Card deletes its Item everywhere", async ({
  page,
}) => {
  await placeOnTwoBoards(page);
  await card(page, "Alpha").focus();
  await page.keyboard.press("Control+Delete");
  await expect(card(page, "Delta")).toBeFocused();
  await expectAlphaNowhere(page);

  await page.keyboard.press("Control+z");
  await expectAlphaEverywhere(page);
});

test("a Card's control shows ✕ only while Ctrl or Cmd is held", async ({
  page,
}) => {
  await dropOnto(page, "Alpha", "One");
  const control = deleteControl(page, "Alpha");
  const symbol = () =>
    control.evaluate((el) => getComputedStyle(el, "::before").content);
  await card(page, "Alpha").hover();
  expect(await symbol()).toBe('"<"');

  for (const key of ["Control", "Meta"]) {
    await page.keyboard.down(key);
    expect(await symbol()).toBe('"✕"');
    await page.keyboard.up(key);
    expect(await symbol()).toBe('"<"');
  }

  // Released outside the window, it sends no keyup.
  await page.keyboard.down("Control");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  expect(await symbol()).toBe('"<"');
  // Still held when the focus comes back: the pointer says so.
  await control.hover();
  expect(await symbol()).toBe('"✕"');
  await page.keyboard.up("Control");

  // Without the focus there are no key events, so a move within the control says it, both ways.
  const box = (await control.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const CTRL = 2;
  for (const [step, modifiers, shown] of [
    [1, CTRL, '"✕"'],
    [2, 0, '"<"'],
  ] as const) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: box.x + box.width / 2 + step,
      y: box.y + box.height / 2,
      modifiers,
    });
    expect(await symbol()).toBe(shown);
  }
});

test("a plain click on a Card's < control keeps the Item", async ({ page }) => {
  await placeOnTwoBoards(page);
  await deleteControl(page, "Alpha").click();
  await expect(cardTitles(page, "One")).toHaveText(["Charlie", "Delta"]);
  await expect(row(page, "Alpha")).toHaveCount(1);
  await openBoard(page, "Later");
  await expect(cardTitles(page, "Three")).toHaveText(["Alpha", "Echo"]);
});

const find = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "Search My pile" });
const sortBy = (page: Page) =>
  panel(page).getByRole("combobox", { name: "Sort My pile" });

test("searches the open Pile, shows the count and clears on Esc; a dropped row still makes its Card", async ({
  page,
}) => {
  await addBox(page).fill("Charlie\nDoom 10\nDoom 2");
  await addBox(page).press("Enter");
  await addBox(page).blur();

  await find(page).fill("doom");
  await expect(rowTitles(page)).toHaveText(["Doom 10", "Doom 2"]);
  await expect(panel(page).getByRole("status")).toHaveText("2 found");

  await sortBy(page).selectOption({ label: "Title A–Z" });
  await expect(rowTitles(page)).toHaveText(["Doom 2", "Doom 10"]);
  await dropOnto(page, "Doom 2", "One");
  await expect(cardTitles(page, "One")).toHaveText(["Doom 2"]);

  await find(page).press("Escape");
  await expect(find(page)).toHaveValue("");
  await expect(rowTitles(page)).toHaveText([
    "Alpha",
    "Bravo",
    "Charlie",
    "Doom 10",
  ]);
});

test("a Pile's sort survives a reload, and Pile order restores the ranking", async ({
  page,
}) => {
  await addBox(page).fill("Charlie");
  await addBox(page).press("Enter");
  await addBox(page).blur();
  await sortBy(page).selectOption({ label: "Title Z–A" });
  await expect(rowTitles(page)).toHaveText(["Charlie", "Bravo", "Alpha"]);

  await page.reload();
  await expect(sortBy(page)).toHaveValue("title-desc");
  await expect(rowTitles(page)).toHaveText(["Charlie", "Bravo", "Alpha"]);

  await sortBy(page).selectOption({ label: "Pile order" });
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
  await page.reload();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("clicking the open Pile's header closes it, and a reload keeps it closed; opening another closes the first", async ({
  page,
}) => {
  await expect(header(page)).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page)).toHaveCount(2);
  await header(page).click();
  await expect(header(page)).toHaveAttribute("aria-expanded", "false");
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  await expect(header(page)).toHaveAttribute("aria-expanded", "false");
  await expect(rows(page)).toHaveCount(0);
  await header(page).click();
  await expect(header(page)).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page)).toHaveCount(2);
});

test("a closed Source Pile shows only its name and Item count, and opening it shows its row", async ({
  page,
}) => {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog
    .getByRole("textbox", { name: "Rows" })
    .fill("Alpha\nBravo\nCharlie");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);

  const source = panel(page).getByRole("button", { name: /^Wishlist/ });
  await expect(source).toHaveAttribute("aria-expanded", "true");
  await expect(source).toContainText("3 items · 3 unplaced");

  await source.click();
  await expect(source).toHaveText(/^\s*Wishlist\s*\(3\)\s*$/);
  await expect(
    panel(page).getByRole("button", { name: "Pile menu: Wishlist" }),
  ).toHaveCount(0);

  await source.click();
  await expect(
    panel(page).getByRole("button", { name: "Pile menu: Wishlist" }),
  ).toBeVisible();
});

test("the panel's edge resizes it by mouse and keyboard, within limits, and a reload keeps it", async ({
  page,
}) => {
  const handle = page.getByRole("separator", { name: "Resize piles panel" });
  const width = async () => (await panel(page).boundingBox())!.width;
  await expect(handle).toHaveAttribute("aria-valuenow", "320");
  expect(await width()).toBe(320);

  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await expect(handle).toHaveAttribute("aria-valuenow", "336");
  await page.keyboard.press("End");
  await expect(handle).toHaveAttribute("aria-valuenow", "640");
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "200");

  const box = (await handle.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(450, y);
  await page.mouse.up();
  expect(await width()).toBe(450);

  await page.reload();
  expect(await width()).toBe(450);
  await handle.dblclick();
  expect(await width()).toBe(320);
});

test("Ctrl+Enter in My pile's add box adds the Item and opens no editor", async ({
  page,
}) => {
  await addBox(page).fill("Charlie");
  await addBox(page).press("Control+Enter");
  await expect(row(page, "Charlie")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Edit card" })).toBeHidden();
});

test("a Target URL added to a Plain-text Item leaves its Cards on every Board titled by the text", async ({
  page,
}) => {
  await placeOnTwoBoards(page);
  await card(page, "Alpha").dblclick();
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await dialog
    .getByRole("textbox", { name: "Target URL" })
    .fill("https://example.com/a");
  await dialog.getByRole("button", { name: "Save" }).click();
  const link = card(page, "Alpha").getByRole("link");
  await expect(link).toHaveAttribute("href", "https://example.com/a");
  await openBoard(page, "Later");
  await expect(cardTitles(page, "Three")).toHaveText(["Alpha", "Echo"]);
  await expect(link).toHaveAttribute("href", "https://example.com/a");
  await openBoard(page, "Games");
  // One undo step gives every Card its plain text back.
  await page.keyboard.press("Control+z");
  await expect(link).toHaveCount(0);
  await expectAlphaEverywhere(page);
});

test("a Target URL added to a Plain-text Item keeps the title override a Card already has", async ({
  page,
}) => {
  await placeOnTwoBoards(page);
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  const save = dialog.getByRole("button", { name: "Save" });
  await openBoard(page, "Later");
  await card(page, "Alpha").dblclick();
  await dialog.getByRole("textbox", { name: "Title override" }).fill("Mine");
  await save.click();
  await openBoard(page, "Games");
  await card(page, "Alpha").dblclick();
  await dialog
    .getByRole("textbox", { name: "Target URL" })
    .fill("https://example.com/a");
  await save.click();
  await expect(cardTitles(page, "One")).toHaveText([
    "Charlie",
    "Alpha",
    "Delta",
  ]);
  await openBoard(page, "Later");
  await expect(cardTitles(page, "Three")).toHaveText(["Mine", "Echo"]);
  await expect(card(page, "Mine").getByRole("link")).toHaveAttribute(
    "href",
    "https://example.com/a",
  );
});

const searchAll = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "Search all piles" });
const foundIn = (page: Page, pile: string) =>
  panel(page).getByRole("region", { name: `Found in ${pile}` });
const foundTitles = (page: Page, pile: string) =>
  foundIn(page, pile).locator(".item .title");

/** Adds a Source of these rows, whose Pile opens. */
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

test("searches all Piles at once, grouped by Pile, and Esc brings the Piles back as they were", async ({
  page,
}) => {
  // My pile alone has its own search.
  await expect(searchAll(page)).toHaveCount(0);
  await addBox(page).fill("Doom 2");
  await addBox(page).press("Enter");
  await addSource(page, "Wishlist", ["Doom 3", "Go"]);
  const pileSearch = panel(page).getByRole("searchbox", {
    name: "Search Wishlist",
  });
  await pileSearch.fill("go");

  await searchAll(page).fill("doom");
  await expect(foundTitles(page, "My pile")).toHaveText(["Doom 2"]);
  await expect(foundTitles(page, "Wishlist")).toHaveText(["Doom 3"]);
  await expect(panel(page).getByRole("status")).toHaveText("2 found");
  await expect(pileSearch).toBeHidden();

  await searchAll(page).fill("alpha");
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha"]);
  await expect(foundIn(page, "Wishlist")).toHaveCount(0);

  await searchAll(page).press("Escape");
  await expect(searchAll(page)).toHaveValue("");
  await expect(header(page)).toBeVisible();
  await expect(pileSearch).toHaveValue("go");
  await expect(rowTitles(page)).toHaveText(["Go"]);
});

test("the ✕ of each of the panel's search boxes clears that box alone", async ({
  page,
}) => {
  await addSource(page, "Wishlist", ["Doom 3", "Go"]);
  const pileSearch = panel(page).getByRole("searchbox", {
    name: "Search Wishlist",
  });
  // The open Pile's search is hidden while the panel's holds text, and so is its ✕.
  const clear = panel(page).getByRole("button", { name: "Clear search" });
  await expect(clear).toHaveCount(0);
  await pileSearch.fill("go");
  await expect(rowTitles(page)).toHaveText(["Go"]);
  await searchAll(page).fill("alpha");
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha"]);

  await clear.click();
  await expect(searchAll(page)).toHaveValue("");
  await expect(searchAll(page)).toBeFocused();
  await expect(pileSearch).toHaveValue("go");
  await expect(rowTitles(page)).toHaveText(["Go"]);

  await clear.click();
  await expect(pileSearch).toHaveValue("");
  await expect(pileSearch).toBeFocused();
  await expect(rowTitles(page)).toHaveText(["Doom 3", "Go"]);
  await expect(clear).toHaveCount(0);
});

test("a row found in a closed Pile drags onto a List, is counted once Placed, and can be deleted", async ({
  page,
}) => {
  await addSource(page, "Wishlist", ["Doom 3", "Go"]);
  await searchAll(page).fill("a");
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha", "Bravo"]);

  await dragTo(
    page,
    foundIn(page, "My pile").locator(".item", { hasText: "Alpha" }),
    list(page, "One").getByRole("textbox"),
  );
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(foundTitles(page, "My pile")).toHaveText(["Bravo"]);
  await expect(panel(page).getByRole("status")).toHaveText(
    "1 found · 1 placed, hidden",
  );
  await showPlaced(page).check();
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha", "Bravo"]);

  const bravo = foundIn(page, "My pile").locator(".item", { hasText: "Bravo" });
  await bravo.hover();
  await bravo.getByRole("button", { name: "Delete item" }).click();
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha"]);
  // The focus is on the row left, not in the search box, so Ctrl+Z is the app's.
  await page.keyboard.press("Control+z");
  await expect(foundTitles(page, "My pile")).toHaveText(["Alpha", "Bravo"]);
});

test("a Pile's header row tints as a whole when its name or its menu's button is hovered", async ({
  page,
}) => {
  await addSource(page, "Wishlist", ["Doom 3"]);
  const headerRow = panel(page).locator(".header-row", { hasText: "Wishlist" });
  const name = headerRow.getByRole("button", { name: /^Wishlist/ });
  const menu = headerRow.getByRole("button", { name: "Pile menu: Wishlist" });
  const clear = "rgba(0, 0, 0, 0)";
  await expect(headerRow).toHaveCSS("box-shadow", "none");

  await name.hover();
  await expect(headerRow).toHaveCSS("box-shadow", /inset/);
  await expect(name).toHaveCSS("background-color", clear);
  await expect(menu).toHaveCSS("background-color", clear);

  await menu.hover();
  await expect(headerRow).toHaveCSS("box-shadow", /inset/);
  await expect(menu).not.toHaveCSS("background-color", clear);
});

test("opening another Pile ends the search of all Piles", async ({ page }) => {
  await addSource(page, "Wishlist", ["Doom 3"]);
  await searchAll(page).fill("doom");
  await expect(foundIn(page, "Wishlist")).toBeVisible();
  await addSource(page, "Library", ["Go"]);
  await expect(searchAll(page)).toHaveValue("");
  await expect(rowTitles(page)).toHaveText(["Go"]);
});

test("a changed search of all Piles starts at the top of its results", async ({
  page,
}) => {
  const titles = Array.from({ length: 100 }, (_, i) => `Doom ${i + 1}`);
  await addSource(page, "Wishlist", titles);
  await searchAll(page).fill("doo");
  await foundTitles(page, "Wishlist").last().scrollIntoViewIfNeeded();
  await expect(panel(page).getByRole("status")).not.toBeInViewport();
  await searchAll(page).fill("doom");
  await expect(panel(page).getByRole("status")).toBeInViewport();
});

/** `Doom 1` to `Doom <count>`, or with another word. */
const numbered = (count: number, word = "Doom") =>
  Array.from({ length: count }, (_, i) => `${word} ${i + 1}`);
const foundHeader = (page: Page, pile: string) =>
  foundIn(page, pile).getByRole("button", { name: new RegExp(`^${pile} \\(`) });
const showAll = (page: Page, pile: string) =>
  foundIn(page, pile).getByRole("button", { name: /^Show all/ });

test("a search with more than 200 matches shows the first 30 of every Pile, and Show all the rest", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(190));
  await addSource(page, "Library", [...numbered(10, "Quake"), "Doom 500"]);
  await addSource(page, "Backlog", ["Doom 501", "Quake 90"]);
  await addSource(page, "Films", numbered(9, "Doom film"));

  // 190 + 1 + 1 + 9 matches.
  await searchAll(page).fill("doom");
  await expect(panel(page).getByRole("status")).toHaveText("201 found");
  await expect(foundTitles(page, "Wishlist")).toHaveCount(30);
  await expect(foundHeader(page, "Wishlist")).toContainText("(190)");
  await expect(foundTitles(page, "Library")).toHaveText(["Doom 500"]);
  await expect(showAll(page, "Library")).toHaveCount(0);
  await expect(foundTitles(page, "Films")).toHaveCount(9);

  await expect(showAll(page, "Wishlist")).toHaveText("Show all 190");
  await showAll(page, "Wishlist").click();
  await expect(foundTitles(page, "Wishlist")).toHaveCount(190);
  await expect(showAll(page, "Wishlist")).toHaveCount(0);
  // The first row it added has the focus.
  await expect(
    foundIn(page, "Wishlist").locator(".item").nth(30).getByRole("button"),
  ).toBeFocused();

  // Another text starts from the first rows again.
  await searchAll(page).fill("doo");
  await expect(foundTitles(page, "Wishlist")).toHaveCount(30);

  // Deleting the last row shown brings the next one up, with the focus.
  const last = foundIn(page, "Wishlist").locator(".item").nth(29);
  await last.hover();
  await last.getByRole("button", { name: "Delete item" }).click();
  // 200 matches are left, so they all show.
  await expect(foundTitles(page, "Wishlist")).toHaveCount(189);
  await expect(foundTitles(page, "Wishlist").nth(29)).toHaveText("Doom 31");
  await expect(
    foundIn(page, "Wishlist").locator(".item").nth(29).getByRole("button"),
  ).toBeFocused();
  await expect(showAll(page, "Wishlist")).toHaveCount(0);
});

test("each Pile found collapses by its name, and stays so until the search is cleared", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(60));
  await addSource(page, "Library", ["Doom 500", "Go"]);
  await searchAll(page).fill("doom");
  const wishlist = foundHeader(page, "Wishlist");
  await expect(wishlist).toHaveAttribute("aria-expanded", "true");

  // From far down its rows, where its name is still in view.
  await foundTitles(page, "Wishlist").last().scrollIntoViewIfNeeded();
  await expect(wishlist).toBeInViewport();
  await wishlist.click();
  await expect(foundTitles(page, "Wishlist")).toHaveCount(0);
  await expect(wishlist).toHaveAttribute("aria-expanded", "false");
  await expect(wishlist).toContainText("(60)");
  await expect(wishlist).toBeInViewport();
  await expect(wishlist).toBeFocused();
  await expect(foundTitles(page, "Library")).toHaveText(["Doom 500"]);

  // The focus after a delete skips the collapsed Pile.
  const row = foundIn(page, "Library").locator(".item");
  await row.hover();
  await row.getByRole("button", { name: "Delete item" }).click();
  await expect(foundIn(page, "Library")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(foundTitles(page, "Library")).toHaveText(["Doom 500"]);

  await searchAll(page).fill("doo");
  await expect(foundTitles(page, "Library")).toHaveText(["Doom 500"]);
  await expect(foundTitles(page, "Wishlist")).toHaveCount(0);

  await searchAll(page).fill("");
  await searchAll(page).fill("doom");
  await expect(foundTitles(page, "Wishlist")).toHaveCount(60);
});

test("hiding the panel keeps what is collapsed and shown in full in the search of all Piles", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(150));
  await addSource(page, "Library", numbered(60, "Doom film"));
  await searchAll(page).fill("doom");
  await foundHeader(page, "Wishlist").click();
  await showAll(page, "Library").click();
  await expect(foundTitles(page, "Library")).toHaveCount(60);

  await page.getByTitle("Hide piles").click();
  await expect(searchAll(page)).toHaveCount(0);
  await page.getByTitle("Show piles").click();
  await expect(searchAll(page)).toHaveValue("doom");
  await expect(foundHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(foundTitles(page, "Library")).toHaveCount(60);
});

test("in the search of all Piles, a row that takes the focus is in view, below its Pile's header row", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(210));
  await addSource(page, "Library", ["Doom 500"]);
  await searchAll(page).fill("doom");

  // The next row is none, and the previous one is the last that shows, not one of the hidden 180.
  const only = foundIn(page, "Library").locator(".item");
  await only.hover();
  await only.getByRole("button", { name: "Delete item" }).click();
  await expect(foundIn(page, "Library")).toHaveCount(0);
  const wishlist = foundIn(page, "Wishlist").locator(".item");
  await expect(wishlist).toHaveCount(30);
  await expect(wishlist.last().getByRole("button")).toBeFocused();

  // Back up through the rows, which scroll under the header row.
  const header = (await foundHeader(page, "Wishlist").boundingBox())!;
  for (let i = 28; i >= 0; i -= 1) {
    // From a row's button to the row, then to the button of the one above.
    await page.keyboard.press("Shift+Tab");
    await expect(wishlist.nth(i + 1)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    const button = wishlist.nth(i).getByRole("button");
    await expect(button).toBeFocused();
    const box = await button.boundingBox();
    expect(box?.y, `row ${i + 1}`).toBeGreaterThanOrEqual(
      header.y + header.height,
    );
  }
});

test("Enter held down on Show all deletes none of the rows it adds", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(210));
  await searchAll(page).fill("doom");
  await showAll(page, "Wishlist").focus();
  await page.keyboard.down("Enter");
  const added = foundIn(page, "Wishlist").locator(".item").nth(30);
  await expect(added.getByRole("button")).toBeFocused();
  // Each further `down` is a key repeat.
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(panel(page).getByRole("status")).toHaveText("210 found");

  // A new press does delete.
  await page.keyboard.press("Enter");
  await expect(panel(page).getByRole("status")).toHaveText("209 found");
});

test("in the search of all Piles, Show all scrolls clear of its Pile's header row when it takes the focus", async ({
  page,
}) => {
  await addSource(page, "Wishlist", numbered(180));
  await addSource(page, "Library", numbered(60, "Doom film"));
  await searchAll(page).fill("doom");
  const button = showAll(page, "Wishlist");
  // Under the header row, with the next Pile's right below.
  await button.evaluate((element) => {
    const results = element.closest(".results")!;
    results.scrollTop +=
      element.getBoundingClientRect().top - results.getBoundingClientRect().top;
  });
  await foundHeader(page, "Library").evaluate((element: HTMLElement) =>
    element.focus({ preventScroll: true }),
  );
  await page.keyboard.press("Shift+Tab");
  await expect(button).toBeFocused();
  const header = (await foundHeader(page, "Wishlist").boundingBox())!;
  const box = (await button.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
});
