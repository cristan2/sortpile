import { expect, test, type Page } from "@playwright/test";
import { dragTo, moveTo, startDrag } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of T5: Sources and their Piles (SPEC §4), with the development-only `fake` Source kind,
 * whose rows are the lines of its Rows field. Each test starts with a Board with the List "One" and a
 * fake Source "Wishlist" delivering Alpha, Bravo and Charlie.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileSection = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
/** The rows of the open Pile, without the drag ghost. */
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const row = (page: Page, title: string) =>
  panel(page).locator(".items > .item").filter({ hasText: title });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const rowsField = (page: Page) =>
  page.getByRole("dialog").getByRole("textbox", { name: "Rows" });

async function pileCommand(page: Page, pile: string, command: string) {
  await page.getByRole("button", { name: `Pile menu: ${pile}` }).click();
  await page.getByRole("button", { name: command, exact: true }).click();
}

/** Changes a fake Source's rows in its settings. */
async function setRows(page: Page, pile: string, rows: string): Promise<void> {
  await pileCommand(page, pile, "Settings…");
  await rowsField(page).fill(rows);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("One");
  await field.press("Enter");
  await field.press("Escape");

  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await rowsField(page).fill("Alpha\nBravo\nCharlie");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Wishlist");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pileHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("refreshing keeps an Item with a Card as an Orphan in My pile, and undo takes the refresh back", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Alpha"),
    list(page, "One").getByRole("textbox"),
  );
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
  await expect(pileSection(page, "Wishlist")).toContainText("Refreshed ");

  await setRows(page, "Wishlist", "Charlie\nDelta");
  await pileCommand(page, "Wishlist", "Refresh");
  await expect(rowTitles(page)).toHaveText(["Charlie", "Delta"]);
  await expect(pileHeader(page, "Wishlist")).toContainText(
    "2 items · 2 unplaced",
  );
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);

  await pileHeader(page, "My pile").click();
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(rowTitles(page)).toHaveText(["Alpha"]);

  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText([]);
  await pileHeader(page, "Wishlist").click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);
});

test("a failed refresh shows its error on the Pile and keeps the Pile", async ({
  page,
}) => {
  await setRows(page, "Wishlist", "Alpha\n!fail The wishlist is private.");
  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect(pileSection(page, "Wishlist").getByRole("alert")).toHaveText(
    "⚠ The wishlist is private.",
  );
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo", "Charlie"]);

  await setRows(page, "Wishlist", "Alpha");
  await pileCommand(page, "Wishlist", "Refresh");
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
  await expect(pileSection(page, "Wishlist").getByRole("alert")).toHaveCount(0);
});

test("the last refresh turns orange after 10 days and red after 30, on a coloured Pile too, until a refresh", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  const refreshed = pileSection(page, "Wishlist").getByText(/^Refreshed /);
  const MUTED = "rgb(87, 87, 87)";
  const ORANGE = "rgb(148, 88, 26)";
  const RED = "rgb(160, 62, 58)";
  await expect(refreshed).toHaveCSS("color", MUTED);
  await expect(refreshed).not.toHaveAttribute("title");

  // A custom Pile colour, whose text is white, stays in the header row.
  await pileCommand(page, "Wishlist", "Colour…");
  const dialog = page.getByRole("dialog", { name: "Pile colour" });
  await dialog.getByLabel("Custom colour").fill("#1a2b3c");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  const start = Date.now();
  const openAfterDays = async (days: number) => {
    await page.clock.setFixedTime(start + days * 24 * 60 * 60 * 1000);
    await page.reload();
  };
  await openAfterDays(9);
  await expect(refreshed).toHaveCSS("color", MUTED);
  await openAfterDays(12.5);
  await expect(refreshed).toHaveCSS("color", ORANGE);
  await expect(refreshed).toHaveAttribute("title", "Refreshed 12 days ago");
  await openAfterDays(31.5);
  await expect(refreshed).toHaveCSS("color", RED);
  await expect(refreshed).toHaveAttribute("title", "Refreshed 31 days ago");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(refreshed).toHaveCSS("color", "rgb(222, 143, 137)");
  await page.emulateMedia({ colorScheme: "light" });

  // My pile is never refreshed, so it has no such line.
  await pileHeader(page, "My pile").click();
  await expect(pileHeader(page, "My pile")).toContainText("0 items");
  await expect(pileSection(page, "My pile")).not.toContainText("Refreshed");

  await pileHeader(page, "Wishlist").click();
  await pileCommand(page, "Wishlist", "Refresh");
  await expect(refreshed).toHaveCSS("color", MUTED);
  await expect(refreshed).not.toHaveAttribute("title");
});

test("renames a Source, and deleting it with Keep Cards leaves its placed Items in My pile", async ({
  page,
}) => {
  await pileCommand(page, "Wishlist", "Rename");
  const nameField = page.getByRole("textbox", { name: "Source name" });
  await nameField.fill("Steam");
  await nameField.press("Enter");
  await expect(pileHeader(page, "Steam")).toBeVisible();

  await dragTo(
    page,
    row(page, "Bravo"),
    list(page, "One").getByRole("textbox"),
  );
  await expect(cardTitles(page, "One")).toHaveText(["Bravo"]);

  await pileCommand(page, "Steam", "Delete source…");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Delete its 1 Card from your Boards too?");
  await dialog.getByRole("button", { name: "Keep Cards" }).click();
  await expect(pileHeader(page, "Steam")).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText(["Bravo"]);
  await expect(pileHeader(page, "My pile")).toContainText(
    "1 item · 0 unplaced",
  );
});

test("deleting a Source with Delete Cards removes its Cards too", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Bravo"),
    list(page, "One").getByRole("textbox"),
  );
  await pileCommand(page, "Wishlist", "Delete source…");
  await page.getByRole("button", { name: "Delete Cards" }).click();
  await expect(pileHeader(page, "Wishlist")).toHaveCount(0);
  await expect(cardTitles(page, "One")).toHaveText([]);
  await expect(pileHeader(page, "My pile")).toContainText("0 items");
});

test("a refresh that delivers an Orphan again takes it back from My pile", async ({
  page,
}) => {
  await dragTo(
    page,
    row(page, "Alpha"),
    list(page, "One").getByRole("textbox"),
  );
  await setRows(page, "Wishlist", "Bravo");
  await pileCommand(page, "Wishlist", "Refresh");
  // A closed Pile shows only its count (F15): open it to read "N items".
  await pileHeader(page, "My pile").click();
  await expect(pileHeader(page, "My pile")).toContainText("1 item");
  await pileHeader(page, "Wishlist").click();
  await setRows(page, "Wishlist", "Alpha\nBravo");
  await pileCommand(page, "Wishlist", "Refresh");
  await expect(pileHeader(page, "Wishlist")).toContainText(
    "2 items · 1 unplaced",
  );
  await pileHeader(page, "My pile").click();
  await expect(pileHeader(page, "My pile")).toContainText("0 items");
  await expect(cardTitles(page, "One")).toHaveText(["Alpha"]);
});

const pileNames = (page: Page) => panel(page).locator(".pile .name");

test("Piles reorder by dragging their headers, a click still opens them, and undo and a reload keep up", async ({
  page,
}) => {
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  // The open Pile, by its header, above the closed one: the line shows where, across the panel.
  await startDrag(page, pileHeader(page, "Wishlist"));
  await moveTo(page, pileHeader(page, "My pile"), "before");
  const line = page.locator(".drag-indicator");
  await expect(line).toBeVisible();
  expect((await line.boundingBox())!.width).toBeGreaterThan(200);
  await page.mouse.up();
  await expect(pileNames(page)).toHaveText(["Wishlist", "My pile"]);
  await expect(pileHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "true",
  );

  await page.reload();
  await expect(pileNames(page)).toHaveText(["Wishlist", "My pile"]);

  // The closed one above the open one, whose Items are part of what it passes.
  await dragTo(
    page,
    pileHeader(page, "My pile"),
    pileHeader(page, "Wishlist"),
    "before",
  );
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["Wishlist", "My pile"]);

  await pileHeader(page, "My pile").click();
  await expect(pileHeader(page, "My pile")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("Esc cancels a Pile's drag, and Alt+arrows move it with its name keeping the focus", async ({
  page,
}) => {
  await startDrag(page, pileHeader(page, "Wishlist"));
  await moveTo(page, pileHeader(page, "My pile"), "before");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);

  await pileHeader(page, "Wishlist").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(pileNames(page)).toHaveText(["Wishlist", "My pile"]);
  await expect(pileHeader(page, "Wishlist")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  await expect(pileHeader(page, "Wishlist")).toBeFocused();
});

test("Esc during a Pile's drag, then a release over its header, neither opens nor closes it", async ({
  page,
}) => {
  await startDrag(page, pileHeader(page, "Wishlist"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(pileHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  // The next click is a click again.
  await pileHeader(page, "Wishlist").click();
  await expect(pileHeader(page, "Wishlist")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("the open Pile keeps its scroll position when the Piles change places", async ({
  page,
}) => {
  const rows = Array.from({ length: 60 }, (_, index) => `Game ${index}`);
  await setRows(page, "Wishlist", rows.join("\n"));
  await pileCommand(page, "Wishlist", "Refresh");
  await expect(rowTitles(page)).toHaveCount(60);
  const items = pileSection(page, "Wishlist").locator(".items");
  await items.evaluate((el) => (el.scrollTop = 300));

  // Whichever of the two elements moves, one of these moves the open Pile's.
  await pileHeader(page, "Wishlist").focus();
  for (const [key, names] of [
    ["Alt+ArrowUp", ["Wishlist", "My pile"]],
    ["Alt+ArrowDown", ["My pile", "Wishlist"]],
    ["Control+z", ["Wishlist", "My pile"]],
  ] as const) {
    await page.keyboard.press(key);
    await expect(pileNames(page)).toHaveText([...names]);
    await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(300);
  }
  await dragTo(
    page,
    pileHeader(page, "My pile"),
    pileHeader(page, "Wishlist"),
    "before",
  );
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  await expect.poll(() => items.evaluate((el) => el.scrollTop)).toBe(300);
});
