import { expect, test, type Locator, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { boardPicker, startOnBoard, toggleLock } from "./start.ts";

/**
 * User flows of U38: each Board chooses which Piles show (SPEC §7.2). Each test starts on the Board "To
 * play" with a List "Next", Doom 2 in My pile, and the Piles "Wishlist" (Doom 3, Go) and "Watchlist"
 * (Doom, Alien), the last of them open.
 */

const MANY_PILES = 30;

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileNames = (page: Page) => panel(page).locator(".pile .header .name");
const pileHeader = (page: Page, name: string) =>
  panel(page)
    .getByRole("region", { name, exact: true })
    .locator("button.header");
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const choose = (page: Page) =>
  panel(page).getByRole("button", { name: /^Piles on this board…/ });
const checklist = (page: Page, board = "To play") =>
  page.getByRole("group", { name: `Piles shown on ${board}` });
const searchAll = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "Search all piles" });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });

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
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Source" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill(titles.join("\n"));
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Add pile" }).click();
  await expect(dialog).toHaveCount(0);
}

async function addBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name: "+ New board" }).click();
  await page.getByRole("textbox", { name: "New board name" }).fill(name);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

async function openBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** Ticks or unticks Piles in the checklist, and closes it. */
async function toggle(page: Page, ...names: string[]): Promise<void> {
  await choose(page).click();
  for (const name of names)
    await checklist(page).getByRole("checkbox", { name }).click();
  await page.keyboard.press("Escape");
  await expect(checklist(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "To play");
  await addList(page, "Next");
  const myPile = page.getByRole("textbox", { name: "Add to My pile" });
  await myPile.fill("Doom 2");
  await myPile.press("Enter");
  await expect(rowTitles(page)).toHaveText(["Doom 2"]);
  // My pile alone is no choice.
  await expect(choose(page)).toHaveCount(0);
  await addSource(page, "Wishlist", ["Doom 3", "Go"]);
  await addSource(page, "Watchlist", ["Doom", "Alien"]);
  await expect(pileNames(page)).toHaveText([
    "My pile",
    "Wishlist",
    "Watchlist",
  ]);
});

test("the checklist hides Piles on this Board only, through a reload, and undo brings them back", async ({
  page,
}) => {
  await choose(page).click();
  const boxes = checklist(page).getByRole("checkbox");
  await expect(boxes).toHaveCount(3);
  await expect(boxes.first()).toBeFocused();
  await boxes.first().press("Space");
  await checklist(page).getByRole("checkbox", { name: "Watchlist" }).click();
  await expect(pileNames(page)).toHaveText(["Wishlist"]);
  await expect(choose(page)).toHaveText("Piles on this board… (2 hidden)");
  // A tick is one operation, and undo works from the checklist.
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["Wishlist", "Watchlist"]);
  await expect(
    checklist(page).getByRole("checkbox", { name: "Watchlist" }),
  ).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(choose(page)).toBeFocused();

  await addBoard(page, "Films");
  await expect(pileNames(page)).toHaveCount(3);
  await openBoard(page, "To play");
  await expect(pileNames(page)).toHaveText(["Wishlist", "Watchlist"]);
  await page.reload();
  await expect(pileNames(page)).toHaveText(["Wishlist", "Watchlist"]);

  // A new Pile shows, and Select all brings the hidden one back.
  await addSource(page, "Shelf", ["Dune"]);
  await expect(pileNames(page)).toHaveText(["Wishlist", "Watchlist", "Shelf"]);
  await choose(page).click();
  await checklist(page)
    .getByRole("button", { name: "Select all", exact: true })
    .click();
  await expect(pileNames(page)).toHaveCount(4);
});

test("Unselect all and Select all change every Pile in one undo step, and leave the checklist open", async ({
  page,
}) => {
  await toggle(page, "Wishlist");
  await choose(page).click();
  const boxes = checklist(page).getByRole("checkbox");
  const button = (name: string) =>
    checklist(page).getByRole("button", { name, exact: true });
  await button("Unselect all").click();
  await expect(pileNames(page)).toHaveCount(0);
  await expect(boxes).toHaveCount(3);
  await expect(boxes.and(page.locator(":checked"))).toHaveCount(0);
  await expect(button("Unselect all")).toBeFocused();
  // Again changes nothing, so it is no step of its own to undo.
  await button("Unselect all").click();
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Watchlist"]);

  await button("Select all").click();
  await expect(boxes.and(page.locator(":checked"))).toHaveCount(3);
  await expect(pileNames(page)).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Watchlist"]);
});

test("a Pile's menu hides it, on a locked Board too, and its Cards stay", async ({
  page,
}) => {
  await dragTo(
    page,
    panel(page).locator(".items > .item", { hasText: "Alien" }),
    list(page, "Next").getByRole("textbox"),
  );
  await toggleLock(page);
  await panel(page)
    .getByRole("button", { name: "Pile menu: Watchlist" })
    .click();
  await panel(page).getByRole("button", { name: "Hide on this board" }).click();
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  await expect(choose(page)).toHaveText("Piles on this board… (1 hidden)");
  await expect(choose(page)).toBeFocused();
  await expect(list(page, "Next").locator(".card .title")).toHaveText([
    "Alien",
  ]);

  await pileHeader(page, "My pile").click();
  await panel(page).getByRole("button", { name: "Pile menu: My pile" }).click();
  await panel(page).getByRole("button", { name: "Hide on this board" }).click();
  await expect(pileNames(page)).toHaveText(["Wishlist"]);
});

test("a hidden open Pile is closed here, and open again on a Board that shows it", async ({
  page,
}) => {
  await addBoard(page, "Films");
  await openBoard(page, "To play");
  await toggle(page, "Watchlist");
  await expect(pileNames(page)).toHaveText(["My pile", "Wishlist"]);
  await expect(rowTitles(page)).toHaveCount(0);
  await openBoard(page, "Films");
  await expect(rowTitles(page)).toHaveText(["Doom", "Alien"]);
  await openBoard(page, "To play");
  await expect(rowTitles(page)).toHaveCount(0);
  await toggle(page, "Watchlist");
  await expect(rowTitles(page)).toHaveText(["Doom", "Alien"]);
});

test("the search of all Piles and the add box's suggestions leave a hidden Pile out", async ({
  page,
}) => {
  const suggestions = page
    .getByRole("listbox", { name: "Items in your Piles" })
    .getByRole("option");
  await toggle(page, "Wishlist");
  await searchAll(page).fill("doom");
  await expect(rowTitles(page).filter({ visible: true })).toHaveText([
    "Doom 2",
    "Doom",
  ]);
  await searchAll(page).fill("");
  const addBox = page.getByRole("textbox", { name: "Add card to Next" });
  await addBox.pressSequentially("doom");
  await expect(suggestions).toHaveText(["Doom 2", "Doom"]);
  await addBox.fill("");

  // One Pile alone has its own search, and what was typed doesn't come back with the second.
  await searchAll(page).fill("doom");
  await toggle(page, "Watchlist");
  await expect(searchAll(page)).toHaveCount(0);
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await toggle(page, "Watchlist");
  await expect(searchAll(page)).toHaveValue("");
});

test("hiding the open Pile, or a Board that hides it, keeps the search of all Piles", async ({
  page,
}) => {
  const results = rowTitles(page).filter({ visible: true });
  await addBoard(page, "Films");
  await openBoard(page, "To play");
  await searchAll(page).fill("doom");
  // Watchlist is the open one.
  await toggle(page, "Watchlist");
  await expect(searchAll(page)).toHaveValue("doom");
  await expect(results).toHaveText(["Doom 2", "Doom 3"]);
  await openBoard(page, "Films");
  await expect(searchAll(page)).toHaveValue("doom");
  await expect(results).toHaveText(["Doom 2", "Doom 3", "Doom"]);
});

/** Opens the settings of a Board, and returns their checklist. */
async function openSettings(page: Page, board: string): Promise<Locator> {
  await boardPicker(page).click();
  await page.getByRole("button", { name: `Board settings: ${board}` }).click();
  return page.getByRole("group", { name: "Piles shown", exact: true });
}
const save = (page: Page) =>
  page.getByRole("dialog").getByRole("button", { name: "Save" }).click();

test("the Board settings choose the Piles of any Board, on Save", async ({
  page,
}) => {
  await addBoard(page, "Films");
  // Not the open one, whose panel stays as it is.
  let shown = await openSettings(page, "To play");
  await expect(shown.getByRole("checkbox")).toHaveCount(3);
  await shown.getByRole("checkbox", { name: "Wishlist" }).click();
  await save(page);
  await expect(pileNames(page)).toHaveCount(3);
  await openBoard(page, "To play");
  await expect(pileNames(page)).toHaveText(["My pile", "Watchlist"]);

  // Esc discards.
  shown = await openSettings(page, "To play");
  await expect(
    shown.getByRole("checkbox", { name: "Wishlist" }),
  ).not.toBeChecked();
  await shown.getByRole("button", { name: "Unselect all" }).click();
  await expect(shown.locator(":checked")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(pileNames(page)).toHaveCount(2);

  // One Save is one step, with the name and the colour too.
  const bar = page.locator(".top-bar");
  shown = await openSettings(page, "To play");
  await page.getByRole("dialog").getByLabel("Name").fill("Evenings");
  await page.getByRole("dialog").getByRole("radio", { name: "Teal" }).check();
  await shown.getByRole("button", { name: "Select all", exact: true }).click();
  await save(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Evenings");
  await expect(pileNames(page)).toHaveCount(3);
  await expect(bar).toHaveClass(/colored/);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("To play");
  await expect(bar).not.toHaveClass(/colored/);
  await expect(pileNames(page)).toHaveCount(2);

  // A tick in the panel shows in the settings.
  await toggle(page, "Watchlist");
  shown = await openSettings(page, "To play");
  await expect(
    shown.getByRole("checkbox", { name: "Watchlist" }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");
  await toggle(page, "Watchlist");

  await toggleLock(page);
  shown = await openSettings(page, "To play");
  await shown.getByRole("checkbox", { name: "My pile" }).click();
  await save(page);
  await expect(pileNames(page)).toHaveText(["Watchlist"]);
  await expect(choose(page)).toHaveText("Piles on this board… (2 hidden)");
});

test("text added on a List goes to My pile while it is hidden", async ({
  page,
}) => {
  await toggle(page, "My pile");
  const addBox = page.getByRole("textbox", { name: "Add card to Next" });
  await addBox.fill("Chess");
  await addBox.press("Enter");
  await expect(list(page, "Next").locator(".card .title")).toHaveText([
    "Chess",
  ]);
  await toggle(page, "My pile");
  await expect(pileHeader(page, "My pile")).toContainText("(2)");
});

test("a Pile moves past a hidden one by keyboard and by drag", async ({
  page,
}) => {
  await toggle(page, "Wishlist");
  await pileHeader(page, "Watchlist").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(pileNames(page)).toHaveText(["Watchlist", "My pile"]);
  await expect(pileHeader(page, "Watchlist")).toBeFocused();
  // At the top already.
  await page.keyboard.press("Alt+ArrowUp");
  await expect(pileNames(page)).toHaveText(["Watchlist", "My pile"]);
  await toggle(page, "Wishlist");
  await expect(pileNames(page)).toHaveText([
    "Watchlist",
    "My pile",
    "Wishlist",
  ]);

  await toggle(page, "My pile");
  await dragTo(
    page,
    pileHeader(page, "Wishlist"),
    pileHeader(page, "Watchlist"),
    "before",
  );
  await expect(pileNames(page)).toHaveText(["Wishlist", "Watchlist"]);
  await toggle(page, "My pile");
  await expect(pileNames(page)).toHaveText([
    "Wishlist",
    "Watchlist",
    "My pile",
  ]);
});

test("with every Pile hidden the panel says so, and with no Board every Pile shows", async ({
  page,
}) => {
  const note = panel(page).getByText("Every pile is hidden on this board.");
  await toggle(page, "My pile", "Wishlist", "Watchlist");
  await expect(pileNames(page)).toHaveCount(0);
  await expect(note).toBeVisible();
  await expect(choose(page)).toHaveText("Piles on this board… (3 hidden)");
  await expect(
    panel(page).getByRole("button", { name: "Refresh all" }),
  ).toBeVisible();

  await boardPicker(page).click();
  await page.getByRole("button", { name: "Delete To play" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await expect(pileNames(page)).toHaveCount(3);
  await expect(note).toHaveCount(0);
  await expect(choose(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 700 }, hasTouch: true });

  test("the checklist opens whole, and a tap hides a Pile", async ({
    page,
  }) => {
    await choose(page).tap();
    const box = (await checklist(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.y + box.height).toBeLessThanOrEqual(700);
    await checklist(page).getByText("Wishlist").tap();
    await expect(pileNames(page)).toHaveText(["My pile", "Watchlist"]);
    await checklist(page).getByRole("button", { name: "Unselect all" }).tap();
    await expect(pileNames(page)).toHaveCount(0);
  });

  test("with many Piles the Board settings keep Save on the screen", async ({
    page,
  }) => {
    for (let index = 0; index < MANY_PILES; index++) {
      await panel(page).getByRole("button", { name: "+ Add pile…" }).click();
      const field = page
        .getByRole("dialog")
        .getByRole("textbox", { name: "Name" });
      await field.fill(`Pile ${index}`);
      await field.press("Enter");
    }
    const shown = await openSettings(page, "To play");
    await expect(shown.getByRole("checkbox")).toHaveCount(3 + MANY_PILES);
    const dialog = page.getByRole("dialog");
    for (const name of ["Save", "Cancel"])
      await expect(dialog.getByRole("button", { name })).toBeInViewport({
        ratio: 1,
      });
    // On its side too, where the whole dialog scrolls.
    await page.setViewportSize({ width: 700, height: 375 });
    for (const name of ["Save", "Cancel"])
      await expect(dialog.getByRole("button", { name })).toBeInViewport({
        ratio: 1,
      });
    // Nothing that scrolls shows between the buttons and the dialog's edge.
    const box = (await dialog.boundingBox())!;
    const under = await page.evaluate(
      ([x, y]) =>
        document.elementFromPoint(x, y)?.closest(".piles, .buttons")?.className,
      [box.x + box.width / 2, box.y + box.height - 4] as const,
    );
    expect(under).toContain("buttons");
    await shown
      .getByRole("checkbox", { name: `Pile ${MANY_PILES - 1}` })
      .click();
    await save(page);
    await expect(choose(page)).toHaveText("Piles on this board… (1 hidden)");
  });
});
