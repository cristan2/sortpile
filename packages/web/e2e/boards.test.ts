import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { boardPicker, lockSign, startOnBoard } from "./start.ts";
import { STARTER_BOARD_NAME, STARTER_LIST_TITLE } from "../src/names.ts";

/** User flows of B4a and U54: Boards and Lists (SPEC §3.1, §3.2, §7.1, §7.5). Each test starts with no data. */

const mainMenu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

/** The open Board's name in the top bar. */
const boardName = (page: Page) => page.getByRole("heading", { level: 1 });

/** The Lists of the open Board, by title. */
const listTitles = (page: Page) =>
  page.getByRole("heading", { level: 2 }).allInnerTexts();

/** Takes the starter Board as the first Board, named `name`, without its List. */
async function createFirstBoard(page: Page, name: string): Promise<void> {
  await startOnBoard(page, name);
}

async function createBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByRole("textbox", { name: "New board name" }).fill(name);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
}

async function addLists(page: Page, ...titles: string[]): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  for (const title of titles) {
    await field.fill(title);
    await field.press("Enter");
  }
  await field.press("Escape");
}

/** Switches Boards from the Board picker. */
async function openBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(boardName(page)).toHaveText(name);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("a first run opens on the starter Board with one empty List, which Undo leaves", async ({
  page,
}) => {
  await expect(boardName(page)).toHaveText(STARTER_BOARD_NAME);
  expect(await listTitles(page)).toEqual([STARTER_LIST_TITLE]);
  await page.locator("body").press("Control+z");
  await expect(boardName(page)).toHaveText(STARTER_BOARD_NAME);
  expect(await listTitles(page)).toEqual([STARTER_LIST_TITLE]);
  await expect(
    page.getByRole("textbox", { name: `Add card to ${STARTER_LIST_TITLE}` }),
  ).toHaveAttribute("placeholder", "Paste a link or write something…");

  // Renamed, it stays as it is after a reload, and no second starter Board appears.
  await createFirstBoard(page, "Games");
  await page.reload();
  await expect(boardName(page)).toHaveText("Games");
  await boardPicker(page).click();
  await expect(page.locator("li button[aria-current]")).toHaveText(["Games"]);
});

test("a Board with no Cards shows the tips as its background, until its first Card", async ({
  page,
}) => {
  const tips = page.getByText("Things you can try");
  await expect(tips).toBeVisible();
  await expect(page.locator(".tips li")).toHaveText([
    "Import your Steam wishlist with + Create pile from source",
    "Or paste a game's link into a List's box",
    "Make a few Lists: Strategy games, Games for winter…",
    "Drag your games into them. Lists can move too",
    "Experiment with new lists, new sources, new links",
  ]);

  // They are the Board's background: a new List leaves them where they were, and what is at their
  // centre is the Board, not them, so every click and drag goes to the Board.
  const before = await page.locator(".tips").boundingBox();
  await addLists(page, "Second");
  await expect(tips).toBeVisible();
  expect(await page.locator(".tips").boundingBox()).toEqual(before);
  const atCentre = await page.locator(".tips").evaluate((tips) => {
    const { x, y, width, height } = tips.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return hit !== null && !tips.contains(hit);
  });
  expect(atCentre).toBe(true);

  const box = page.getByRole("textbox", { name: "Add card to Second" });
  await box.fill("Hades");
  await box.press("Enter");
  await expect(tips).toBeHidden();
  await expect(page.locator(".tips")).toHaveCount(0);

  // The last Card gone, they come back.
  await page.locator(".card").focus();
  await page.keyboard.press("Delete");
  await expect(page.locator(".card")).toHaveCount(0);
  await expect(tips).toBeVisible();
});

test("creates two Boards, switches, renames and deletes them", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await createBoard(page, "Films");
  await expect(boardName(page)).toHaveText("Films");

  await openBoard(page, "Games");

  // Rename the open Board in its settings.
  const settings = page.getByRole("dialog", { name: "Board settings" });
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Board settings: Games" }).click();
  await settings.getByRole("textbox", { name: "Name" }).fill("Video games");
  await page.keyboard.press("Enter");
  await expect(boardName(page)).toHaveText("Video games");

  // And another Board; Esc discards.
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Board settings: Films" }).click();
  await settings.getByRole("textbox", { name: "Name" }).fill("Nope");
  await page.keyboard.press("Escape");
  await expect(boardPicker(page)).toBeFocused();
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Board settings: Films" }).click();
  await settings.getByRole("textbox", { name: "Name" }).fill("Movies");
  await page.keyboard.press("Enter");
  await expect(settings).toHaveCount(0);
  await boardPicker(page).click();

  // Reorder by dragging: Movies moves above Video games, and the menu stays open.
  const names = page.locator("li button[aria-current]");
  await dragTo(page, names.nth(1), names.nth(0), "before");
  await expect(names).toHaveText(["Movies", "Video games"]);

  // And from the keyboard: Alt+↓ and Alt+↑ on a Board's name, which keeps the focus.
  const movies = page.getByRole("button", { name: "Movies", exact: true });
  await movies.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(names).toHaveText(["Video games", "Movies"]);
  await expect(movies).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(names).toHaveText(["Movies", "Video games"]);

  // Deleting asks first; Cancel keeps the Board.
  await page.getByRole("button", { name: "Delete Video games" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(names).toHaveText(["Movies", "Video games"]);

  // Deleting the open Board opens the first one left.
  await page.getByRole("button", { name: "Delete Video games" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await expect(names).toHaveText(["Movies"]);
  await expect(boardName(page)).toHaveText("Movies");

  // Deleting the last Board leaves the empty state.
  await page.getByRole("button", { name: "Delete Movies" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await expect(
    page.getByRole("heading", { name: "Create your first board" }),
  ).toBeVisible();
});

test("adds, renames and deletes Lists, and undoes a List delete", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await expect(page.getByText("This board has no lists yet.")).toBeVisible();
  await addLists(page, "Next", "Later", "Never");
  expect(await listTitles(page)).toEqual(["Next", "Later", "Never"]);

  // Rename inline; Esc cancels.
  await page.getByRole("button", { name: "Later", exact: true }).click();
  const field = page.getByRole("textbox", { name: "List title" });
  await field.fill("Discarded");
  await field.press("Escape");
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await field.fill("Someday");
  await field.press("Enter");
  expect(await listTitles(page)).toEqual(["Next", "Someday", "Never"]);

  // Delete from the List's menu, then undo and redo with the keyboard.
  await page.getByRole("button", { name: "List menu: Never" }).click();
  await page.getByRole("button", { name: "Delete list" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Next",
    "Someday",
  ]);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Next",
    "Someday",
    "Never",
  ]);
  await page.keyboard.press("Control+y");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Next",
    "Someday",
  ]);
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Next",
    "Someday",
    "Never",
  ]);
});

test("Ctrl+Z undoes the compact toggle while the checkbox has focus", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  const compact = page.getByRole("checkbox", { name: "Compact view" });
  await compact.check();
  await expect(compact).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(compact).not.toBeChecked();
});

test("undo is left to the field while typing", async ({ page }) => {
  await createFirstBoard(page, "Games");
  await addLists(page, "Next");
  await page.getByRole("button", { name: "+ Add list" }).click();
  await page.getByRole("textbox", { name: "New list title" }).fill("Typed");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Next"]);
});

test("keeps Boards, Lists, the open Board and the settings after a reload", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await addLists(page, "Next", "Later");
  await createBoard(page, "Films");
  await addLists(page, "Tonight");
  await openBoard(page, "Games");
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  await mainMenu(page).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
  await page.keyboard.press("Escape");

  await page.reload();

  await expect(boardName(page)).toHaveText("Games");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Next",
    "Later",
  ]);
  await expect(
    page.getByRole("checkbox", { name: "Compact view" }),
  ).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await openBoard(page, "Films");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Tonight"]);
});

test("Help opens from the main menu, and with ?, and Esc closes it", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await addLists(page, "Wishlist");
  const help = page.getByRole("dialog", { name: "Help" });
  const ctrlEnter = help.getByRole("row", { name: /^Ctrl\+Enter / });

  await mainMenu(page).click();
  await page.getByRole("button", { name: "Help" }).click();
  await expect(help).toBeVisible();
  await expect(ctrlEnter).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  await page.keyboard.press("?");
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();

  const addBox = page.getByRole("textbox", { name: "Add card to Wishlist" });
  await addBox.focus();
  await page.keyboard.press("?");
  await expect(addBox).toHaveValue("?");
  await expect(help).toBeHidden();

  // Over an open menu, Esc closes Help alone, and the focus goes back into the menu.
  await mainMenu(page).click();
  const firstInMenu = page.getByRole("combobox", { name: "Theme" });
  await expect(firstInMenu).toBeFocused();
  await page.keyboard.press("?");
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(firstInMenu).toBeFocused();
});

test("Source support opens from the main menu, and the menu has nothing of the Boards", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await mainMenu(page).click();

  // A line parts Sync from Source support. The open Board's commands are in its picker.
  const panelId = await mainMenu(page).getAttribute("aria-controls");
  const commands = page.locator(`[id="${panelId}"]`).locator("button, hr");
  const names = await commands.evaluateAll((elements) =>
    elements.map((element) =>
      element.tagName === "HR" ? "—" : (element.textContent ?? "").trim(),
    ),
  );
  for (const name of names) expect(name).not.toMatch(/board|Games/);
  const help = names.indexOf("Help");
  expect(names.slice(help - 2, help + 2)).toEqual([
    "—",
    "Source support",
    "Help",
    "About",
  ]);

  await page.getByRole("button", { name: "Source support" }).click();
  const dialog = page.getByRole("dialog", { name: "Source support" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("rowheader", { name: "Steam" })).toBeVisible();
  await expect(
    dialog
      .getByRole("row", { name: /^IMDb / })
      .getByRole("listitem")
      .filter({ hasText: "Partly supported: Paste a link" }),
  ).toContainText("A TV series or episode shows no preview");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(mainMenu(page)).toBeFocused();
});

test("a Column's edge resizes it by mouse and keyboard, within limits, and a reload keeps it", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await addLists(page, "Backlog", "Done");
  const handle = page.getByRole("separator", { name: "Resize column Backlog" });
  const other = page.getByRole("separator", { name: "Resize column Done" });
  const width = async (name: string) =>
    (await page.getByRole("region", { name }).boundingBox())!.width;
  await expect(handle).toHaveAttribute("aria-valuenow", "338");

  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await expect(handle).toHaveAttribute("aria-valuenow", "354");
  expect(await width("Backlog")).toBe(354);
  await page.keyboard.press("End");
  await expect(handle).toHaveAttribute("aria-valuenow", "800");
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "220");
  expect(await width("Done")).toBe(338);

  await other.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(other).toHaveAttribute("aria-valuenow", "322");

  const box = (await handle.boundingBox())!;
  const y = box.y + box.height / 2;
  const left = (await page
    .getByRole("region", { name: "Backlog" })
    .boundingBox())!.x;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(left + 400, y, { steps: 4 });
  await page.mouse.up();
  expect(await width("Backlog")).toBe(400);

  await page.reload();
  expect(await width("Backlog")).toBe(400);
  expect(await width("Done")).toBe(322);
  expect(
    await page.evaluate(() => localStorage.getItem("sortpile.columnWidths")),
  ).not.toBeNull();
  await handle.dblclick();
  expect(await width("Backlog")).toBe(338);
});

test("the Board picker lists the Boards, then the open one's commands, and works from the keyboard", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await createBoard(page, "Films");
  await boardPicker(page).focus();
  await page.keyboard.press("Enter");
  const panelId = await boardPicker(page).getAttribute("aria-controls");
  const panel = page.locator(`[id="${panelId}"]`);
  const names = await panel
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map(
        (button) =>
          button.getAttribute("aria-label") ?? button.textContent!.trim(),
      ),
    );
  expect(names).toEqual([
    "Games",
    "Lock board: Games",
    "Board settings: Games",
    "Delete Games",
    "Films",
    "Lock board: Films",
    "Board settings: Films",
    "Delete Films",
    "+ New board",
    "Share board…",
    "Export board: Markdown",
    "Export board: Text",
  ]);

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(boardPicker(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Games", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(boardName(page)).toHaveText("Games");
  await expect(panel).toHaveCount(0);
  await expect(boardPicker(page)).toBeFocused();
});

test("the picker keeps the focus, and forgets a question that was left open", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await createBoard(page, "Films");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await boardPicker(page).press("Enter");
  await button("Delete Games").press("Enter");
  await expect(button("Cancel")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button("Delete Games")).toBeFocused();

  // Closed over its question, it opens on the Boards again.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await expect(button("Games")).toBeFocused();
  await expect(button("Delete board")).toHaveCount(0);

  await button("+ New board").press("Enter");
  await page.keyboard.press("Escape");
  await expect(button("+ New board")).toBeFocused();

  await button("Delete Games").press("Enter");
  await button("Delete board").press("Enter");
  await expect(page.locator("li button[aria-current]")).toBeFocused();
});

test("any Board locks from its row, and the rows are as close as the commands", async ({
  page,
}) => {
  await createFirstBoard(page, "Games");
  await createBoard(page, "Films");
  await boardPicker(page).click();
  const sign = lockSign(page);
  const top = async (name: string) =>
    (await page.getByRole("button", { name, exact: true }).boundingBox())!;
  const games = await top("Games");
  const markdown = await top("Export board: Markdown");
  expect((await top("Lock board: Films")).y - games.y).toBeCloseTo(
    (await top("Export board: Text")).y - markdown.y,
    0,
  );

  // Not the open one: its row says so, and the name doesn't. The buttons stay where they were.
  const lock = page.getByRole("button", { name: "Lock board: Games" });
  const settings = page.getByRole("button", { name: "Board settings: Games" });
  const before = await settings.boundingBox();
  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await expect(sign).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete Games" })).toHaveCount(
    0,
  );
  expect(await settings.boundingBox()).toEqual(before);

  await page.getByRole("button", { name: "Lock board: Films" }).click();
  await expect(sign).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(sign).toHaveCount(0);
  await expect(lock).toHaveAttribute("aria-pressed", "true");
});

test("the Board picker opens over the Piles panel's resize handle", async ({
  page,
}) => {
  const handle = page.getByRole("separator", { name: "Resize piles panel" });
  await boardPicker(page).click();
  const box = (await handle.boundingBox())!;
  const row = (await page
    .getByRole("button", { name: /^Board settings: / })
    .boundingBox())!;
  const panel = (await page.locator(".picker .panel").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = row.y + row.height / 2;
  // They do cross there.
  expect(panel.x).toBeLessThan(box.x);
  expect(panel.x + panel.width).toBeGreaterThan(box.x + box.width);
  const at = () =>
    page.evaluate(
      ([x, y]) => {
        const hit = document.elementFromPoint(x!, y!);
        if (hit?.closest(".picker .panel")) return "picker";
        return hit?.getAttribute("aria-label");
      },
      [x, y],
    );
  expect(await at()).toBe("picker");

  await page.keyboard.press("Escape");
  expect(await at()).toBe("Resize piles panel");
  const before = Number(await handle.getAttribute("aria-valuenow"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 3 });
  await page.mouse.up();
  expect(Number(await handle.getAttribute("aria-valuenow"))).toBeGreaterThan(
    before,
  );
});

test("on a phone the Board picker stays on the screen, with rows for a finger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await boardPicker(page).click();
  const panel = (await page.locator(".picker .panel").boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(360);
  for (const name of [STARTER_BOARD_NAME, "Lock board", "Board settings"]) {
    const button = page.locator(".picker .panel").getByRole("button", { name });
    expect((await button.first().boundingBox())!.height).toBeGreaterThanOrEqual(
      44,
    );
  }
});
