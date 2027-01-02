import { expect, test, type Locator, type Page } from "@playwright/test";
import { startOnBoard, toggleLock } from "./start.ts";

/**
 * User flows of B20: the Piles the user makes and fills by hand (SPEC §4.9, §7.2, §7.4). Each test starts on
 * the Board "Reading" with a List "Next", and the Own pile "Articles", empty and open.
 */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const pileHeader = (page: Page, name: string) =>
  pile(page, name).locator("button.header");
const pileNames = (page: Page) => panel(page).locator(".pile .header .name");
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const addBox = (page: Page, name: string) =>
  page.getByRole("textbox", { name: `Add to ${name}` });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cardTitles = (page: Page) =>
  list(page, "Next").locator(".cards > .card .title");
const addPile = (page: Page) =>
  panel(page).getByRole("button", { name: "+ Add pile…" });
const nameField = (page: Page) =>
  page.getByRole("dialog").getByRole("textbox", { name: "Name" });

async function makePile(page: Page, name: string): Promise<void> {
  await addPile(page).click();
  await nameField(page).fill(name);
  await nameField(page).press("Enter");
  await expect(addBox(page, name)).toBeFocused();
}

async function addTo(page: Page, name: string, text: string): Promise<void> {
  await addBox(page, name).fill(text);
  await addBox(page, name).press("Enter");
  await expect(addBox(page, name)).toHaveValue("");
}

async function fromMenu(page: Page, name: string, command: string) {
  await panel(page)
    .getByRole("button", { name: `Pile menu: ${name}` })
    .click();
  await panel(page).getByRole("button", { name: command }).click();
}

/** Puts the open Pile's first Item on "Next", by keyboard (§7.5). */
async function place(page: Page, title: string): Promise<void> {
  await panel(page).locator(".items > .item", { hasText: title }).click();
  await page.keyboard.press("ArrowRight");
  await expect(cardTitles(page)).toContainText([title]);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  await makePile(page, "Articles");
});

test("a Pile's Type is for the lines that don't say what they are, and is there after a reload", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const type = dialog.getByRole("combobox", { name: "Type" });
  const apply = (name: string) =>
    dialog.getByRole("button", { name, exact: true }).click();
  await addTo(page, "Articles", "Celeste");
  await fromMenu(page, "Articles", "Settings…");
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Articles",
  );
  await type.selectOption("game");
  await apply("Save");
  await expect(
    panel(page).getByRole("button", { name: "Pile menu: Articles" }),
  ).toBeFocused();
  await addTo(
    page,
    "Articles",
    "Hades\nhttps://letterboxd.com/film/heat-1995/",
  );
  await page.reload();
  await expect(rowTitles(page)).toHaveCount(3);

  // The Card editor has no Type for plain text, but a game alone has a completion time.
  const time = dialog.getByRole("textbox", { name: "Your time in hours" });
  const expectGame = async (title: string, isGame: boolean) => {
    await list(page, "Next")
      .locator(".cards > .card", { hasText: title })
      .locator(title === "letterboxd" ? ".details" : ".title")
      .dblclick();
    await expect(dialog).toBeVisible();
    await expect(time).toHaveCount(isGame ? 1 : 0);
    await apply("Cancel");
  };
  for (const title of ["Celeste", "Hades", "letterboxd"]) {
    await panel(page).locator(".items > .item", { hasText: title }).focus();
    await page.keyboard.press("ArrowRight");
  }
  await expect(cardTitles(page)).toHaveCount(3);
  await expectGame("Celeste", false);
  await expectGame("Hades", true);
  await expectGame("letterboxd", false);

  // Refused for want of a name, "to all Items" isn't kept for the next Save.
  const name = dialog.getByRole("textbox", { name: "Name" });
  await fromMenu(page, "Articles", "Settings…");
  await name.fill("");
  await apply("Save and apply to all Items");
  await name.fill("Articles");
  await apply("Save");
  await expect(dialog).toHaveCount(0);
  await expectGame("Celeste", false);

  await fromMenu(page, "Articles", "Settings…");
  await expect(type).toHaveValue("game");
  await apply("Save and apply to all Items");
  await expectGame("Celeste", true);

  await panel(page).getByRole("button", { name: "My pile" }).first().click();
  await panel(page).getByRole("button", { name: "Pile menu: My pile" }).click();
  await expect(
    panel(page).getByRole("button", { name: "Colour…" }),
  ).toBeVisible();
  await expect(
    panel(page).getByRole("button", { name: "Settings…" }),
  ).toHaveCount(0);
});

test("a new Pile takes links and text, and is there after a reload", async ({
  page,
}) => {
  await addTo(
    page,
    "Articles",
    "On naming\nOn testing\nhttps://example.com/essay",
  );
  await expect(rowTitles(page)).toHaveText([
    "On naming",
    "On testing",
    /example\.com/,
  ]);
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await expect(cardTitles(page)).toHaveCount(0);
  await expect(pileHeader(page, "My pile")).toContainText("(0)");

  await page.reload();
  await expect(rowTitles(page)).toHaveText([
    "On naming",
    "On testing",
    /example\.com/,
  ]);

  // It shows wherever a Source's Pile does.
  await panel(page)
    .getByRole("searchbox", { name: "Search all piles" })
    .fill("naming");
  await expect(
    panel(page).locator("[data-found-pile] .header .name"),
  ).toHaveText(["Articles"]);
  await list(page, "Next").getByRole("textbox").fill("testing");
  await expect(page.getByRole("option", { name: /On testing/ })).toBeVisible();
});

test("its name can be given up, and nothing is made", async ({ page }) => {
  await addPile(page).click();
  await nameField(page).fill("Essays");
  await nameField(page).press("Escape");
  await expect(addPile(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(nameField(page)).toHaveValue("");
  await nameField(page).press("Enter");
  await expect(nameField(page)).toBeFocused();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
});

test("making a Pile during a search of all Piles shows it", async ({
  page,
}) => {
  await panel(page)
    .getByRole("searchbox", { name: "Search all piles" })
    .fill("nothing");
  await makePile(page, "Essays");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles", "Essays"]);
});

test("a rename is kept when a click outside closes the menu", async ({
  page,
}) => {
  await fromMenu(page, "Articles", "Rename");
  await page.getByRole("textbox", { name: "Pile name" }).fill("Essays");
  await page.mouse.click(800, 400);
  await expect(pileHeader(page, "Essays")).toBeVisible();
});

test("is renamed from its menu; My pile can't be renamed or deleted", async ({
  page,
}) => {
  await fromMenu(page, "Articles", "Rename");
  const field = page.getByRole("textbox", { name: "Pile name", exact: true });
  await field.fill("Essays");
  await field.press("Enter");
  await expect(pileNames(page)).toHaveText(["My pile", "Essays"]);
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);

  await pileHeader(page, "My pile").click();
  await panel(page).getByRole("button", { name: "Pile menu: My pile" }).click();
  await expect(
    panel(page).getByRole("button", { name: "Colour…" }),
  ).toBeVisible();
  for (const name of ["Rename", "Delete pile…"])
    await expect(panel(page).getByRole("button", { name })).toHaveCount(0);
});

test("an empty Pile is deleted at once, and undo brings it back", async ({
  page,
}) => {
  await fromMenu(page, "Articles", "Delete pile…");
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pileHeader(page, "My pile")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
});

test("deleting a Pile can move its Items to My pile, and their Cards stay", async ({
  page,
}) => {
  await addTo(page, "Articles", "On naming\nOn testing");
  await place(page, "On naming");
  await fromMenu(page, "Articles", "Delete pile…");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Move 2 Items to My pile" }).click();
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(pileHeader(page, "My pile")).toBeFocused();
  await expect(rowTitles(page)).toHaveText(["On testing"]);
  await expect(cardTitles(page)).toHaveText(["On naming"]);

  await page.keyboard.press("Control+z");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await expect(rowTitles(page)).toHaveText(["On testing"]);
});

test("deleting a Pile can delete its Items and Cards, but not a locked Board's", async ({
  page,
}) => {
  await addTo(page, "Articles", "On naming\nOn testing");
  await place(page, "On naming");
  const dialog = page.getByRole("dialog");
  const deleteAll = dialog.getByRole("button", {
    name: "Delete 2 Items and 1 Card",
  });

  await toggleLock(page);
  await fromMenu(page, "Articles", "Delete pile…");
  await deleteAll.click();
  await expect(page.getByRole("alert")).toContainText("is locked");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await toggleLock(page);

  await fromMenu(page, "Articles", "Delete pile…");
  // The three buttons don't fit one row: they take another rather than break their texts.
  const lines = await dialog.getByRole("button").evaluateAll((nodes) =>
    nodes.map((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      return new Set([...text.getClientRects()].map((r) => r.top)).size;
    }),
  );
  expect(lines).toEqual([1, 1, 1]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(cardTitles(page)).toHaveCount(1);
  await expect(
    panel(page).getByRole("button", { name: "Pile menu: Articles" }),
  ).toBeFocused();
  await fromMenu(page, "Articles", "Delete pile…");
  await deleteAll.click();
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(rowTitles(page)).toHaveCount(0);
  await expect(cardTitles(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(cardTitles(page)).toHaveText(["On naming"]);
});

test("a Pile of one's own can be hidden on a Board", async ({ page }) => {
  await fromMenu(page, "Articles", "Hide on this board");
  await expect(pileNames(page)).toHaveText(["My pile"]);
  await expect(
    panel(page).getByRole("button", { name: /^Piles on this board…/ }),
  ).toContainText("1 hidden");
  // No Source: nothing to refresh.
  await expect(
    panel(page).getByRole("button", { name: "Refresh all" }),
  ).toHaveCount(0);
});

test("after a delete the focus goes to the Pile that took its place, or to what shows the others", async ({
  page,
}) => {
  await makePile(page, "Essays");
  await pileHeader(page, "Articles").click();
  await fromMenu(page, "Articles", "Delete pile…");
  await expect(pileNames(page)).toHaveText(["My pile", "Essays"]);
  await expect(pileHeader(page, "Essays")).toBeFocused();

  // Open since the open Pile went.
  await fromMenu(page, "My pile", "Hide on this board");
  await pileHeader(page, "Essays").click();
  await fromMenu(page, "Essays", "Delete pile…");
  await expect(
    panel(page).getByRole("button", { name: /^Piles on this board…/ }),
  ).toBeFocused();
});

test("works by keyboard alone", async ({ page }) => {
  /** Opens the menu that has the focus and presses one of its commands. */
  const press = async (command: string) => {
    await page.keyboard.press("Enter");
    const button = panel(page).getByRole("button", { name: command });
    await expect(button).toBeVisible();
    while (!(await button.evaluate((b) => b === document.activeElement)))
      await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
  };
  await addPile(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Essays");
  await page.keyboard.press("Enter");
  await expect(addBox(page, "Essays")).toBeFocused();
  await page.keyboard.type("On brevity");
  await page.keyboard.press("Enter");
  await expect(rowTitles(page)).toHaveText(["On brevity"]);

  await panel(page).getByRole("button", { name: "Pile menu: Essays" }).focus();
  await press("Rename");
  await page.keyboard.type("Notes");
  await page.keyboard.press("Enter");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles", "Notes"]);
  await expect(
    panel(page).getByRole("button", { name: "Pile menu: Notes" }),
  ).toBeFocused();
  await press("Delete pile…");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  await expect(pileHeader(page, "Articles")).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a Pile is made, filled, renamed and deleted", async ({ page }) => {
    /** Taps, as a finger does, what must lie within the window's width. */
    const tap = async (target: Locator) => {
      const box = (await target.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      await target.tap();
    };
    const command = async (pile: string, name: string) => {
      await tap(
        panel(page).getByRole("button", { name: `Pile menu: ${pile}` }),
      );
      await tap(panel(page).getByRole("button", { name }));
    };
    await tap(addPile(page));
    await nameField(page).fill("Essays");
    await nameField(page).press("Enter");
    await addTo(page, "Essays", "On brevity");
    await expect(rowTitles(page)).toHaveText(["On brevity"]);
    await command("Essays", "Rename");
    const field = page.getByRole("textbox", { name: "Pile name", exact: true });
    await field.fill("Notes");
    await field.press("Enter");
    await command("Notes", "Delete pile…");
    await tap(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Move 1 Item to My pile" }),
    );
    await expect(pileNames(page)).toHaveText(["My pile", "Articles"]);
  });
});
