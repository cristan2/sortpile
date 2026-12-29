import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/** User flows of B4b: Cards (SPEC §3.3, §7.3, §7.4, §7.5). Each test starts with one empty List. */

const cards = (page: Page) => page.locator(".card");
const titles = (page: Page) => page.locator(".card .title");
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Search cards" });
const noteIcon = (page: Page) => page.locator(".card .note");

const threeLines = [
  "https://example.com/games/hades?utm_source=x",
  "https://example.org/celeste/",
  "Hollow Knight",
].join("\n");
const threeTitles = [
  "example.com/games/hades",
  "example.org/celeste",
  "Hollow Knight",
];

/** Pastes from the clipboard, as the user's Ctrl+V does. */
async function paste(page: Page, text: string): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await addBox(page).focus();
  await page.keyboard.press("Control+v");
}

/** Adds Cards (several lines by pasting them) and leaves the add box. */
async function add(page: Page, text: string): Promise<void> {
  if (text.includes("\n")) {
    await paste(page, text);
  } else {
    await addBox(page).fill(text);
    await addBox(page).press("Enter");
  }
  await expect(addBox(page)).toHaveValue("");
  await addBox(page).blur();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
});

test("adds one Card per pasted line, and undoes them in one step", async ({
  page,
}) => {
  await add(page, threeLines);
  await expect(titles(page)).toHaveText(threeTitles);
  await expect(page.locator(".card .rank")).toHaveText(["#1", "#2", "#3"]);

  const link = page.getByRole("link", { name: "example.org/celeste" });
  await expect(link).toHaveAttribute("href", "https://example.org/celeste/");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByRole("link")).toHaveCount(2);

  await page.keyboard.press("Control+z");
  await expect(cards(page)).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(titles(page)).toHaveText(threeTitles);

  await page.reload();
  await expect(titles(page)).toHaveText(threeTitles);
});

test("Shift+Enter starts a new line in the add box", async ({ page }) => {
  await addBox(page).pressSequentially("One");
  await addBox(page).press("Shift+Enter");
  await addBox(page).pressSequentially("Two / three");
  await expect(cards(page)).toHaveCount(0);
  await addBox(page).press("Enter");
  await expect(titles(page)).toHaveText(["One", "Two / three"]);
});

test("edits a Card's title override and note, and its Item", async ({
  page,
}) => {
  await add(page, "Hades");
  const dialog = page.getByRole("dialog", { name: "Edit card" });

  // Esc discards.
  await cards(page).dblclick();
  await dialog.getByRole("textbox", { name: "Note" }).fill("Nope");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(noteIcon(page)).toBeHidden();

  await cards(page).dblclick();
  await dialog.getByRole("textbox", { name: "Title override" }).fill("Mine");
  await dialog.getByRole("textbox", { name: "Note" }).fill("On sale");
  await dialog.getByRole("textbox", { name: "Text" }).fill("Hades II");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(titles(page)).toHaveText(["Mine"]);
  await expect(noteIcon(page)).toBeVisible();

  // Enter on a focused Card opens the editor too.
  await cards(page).press("Enter");
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveValue(
    "Hades II",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(cards(page)).toBeFocused();

  // One Save is one undo step.
  await page.keyboard.press("Control+z");
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(noteIcon(page)).toBeHidden();
});

test("adds and removes the Item's User tags in the editor, and Undo reverses it", async ({
  page,
}) => {
  await add(page, "Hades");
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  const newTag = dialog.getByRole("combobox", { name: "New tag" });
  const yourTags = dialog.getByRole("list", { name: "Your tags" });

  await cards(page).dblclick();
  // Enter adds a tag rather than saving; commas add several, each once whatever its case.
  await newTag.fill("roguelike, Co-op");
  await newTag.press("Enter");
  await expect(dialog).toBeVisible();
  await newTag.fill("co-op");
  await newTag.press("Enter");
  await expect(yourTags.locator(".tag")).toHaveText(["roguelike", "Co-op"]);
  // A tag typed but not added is saved too.
  await newTag.fill("couch");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await cards(page).dblclick();
  await expect(yourTags.locator(".tag")).toHaveText([
    "roguelike",
    "Co-op",
    "couch",
  ]);
  await dialog.getByRole("button", { name: "Remove tag Co-op" }).click();
  await expect(yourTags.locator(".tag")).toHaveText(["roguelike", "couch"]);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.keyboard.press("Control+z");
  await cards(page).dblclick();
  await expect(yourTags.locator(".tag")).toHaveText([
    "roguelike",
    "Co-op",
    "couch",
  ]);
});

test("refuses a Target URL that isn't one", async ({ page }) => {
  await add(page, "https://example.com/a");
  await cards(page).press("Enter");
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("textbox", { name: "Target URL" });
  await field.fill("example.com");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("http://");
  await field.fill("https://example.com/b");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(titles(page)).toHaveText(["example.com/b"]);
});

test("gives a Plain-text Item a Target URL and keeps its text as the title, in one undo step", async ({
  page,
}) => {
  await add(page, "Birthday idea");
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  const url = dialog.getByRole("textbox", { name: "Target URL" });
  const save = dialog.getByRole("button", { name: "Save" });

  await cards(page).dblclick();
  await url.fill("example.com/gift");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("http://");
  await url.fill("https://example.com/gift");
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(titles(page)).toHaveText(["Birthday idea"]);
  await expect(cards(page).getByRole("link")).toHaveAttribute(
    "href",
    "https://example.com/gift",
  );

  // It is a URL Item now, with a URL Item's fields.
  await cards(page).dblclick();
  await expect(url).toHaveValue("https://example.com/gift");
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveCount(0);
  await expect(
    dialog.getByRole("textbox", { name: "Title override" }),
  ).toHaveValue("Birthday idea");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.keyboard.press("Control+z");
  await expect(cards(page).getByRole("link")).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Birthday idea"]);
  await cards(page).dblclick();
  await expect(url).toHaveValue("");
  await expect(
    dialog.getByRole("textbox", { name: "Title override" }),
  ).toHaveValue("");
});

test("a Plain-text Item whose text is cleared can be saved with a Target URL, and gets no title override", async ({
  page,
}) => {
  await add(page, "Birthday idea");
  await cards(page).dblclick();
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await dialog.getByRole("textbox", { name: "Text" }).fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("needs some text");
  await dialog
    .getByRole("textbox", { name: "Target URL" })
    .fill("https://example.com/gift");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(titles(page)).toHaveText(["example.com/gift"]);
});

test("a Target URL another Card's Item has is saved, and both Cards say that their Pile holds a Duplicate", async ({
  page,
}) => {
  await add(page, "https://example.com/gift\nhttps://example.com/b\nIdea");
  const marker = page.getByRole("img", {
    name: "In My pile (with a Duplicate)",
  });
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  const giveUrl = async (index: number) => {
    await cards(page).nth(index).dblclick();
    await dialog
      .getByRole("textbox", { name: "Target URL" })
      .fill("https://example.com/gift");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
  };
  await expect(marker).toHaveCount(0);

  // A Plain-text Item's first link.
  await giveUrl(2);
  await expect(cards(page)).toHaveCount(3);
  await expect(marker).toHaveCount(2);
  await expect(cards(page).nth(0).locator(marker)).toBeVisible();
  await expect(cards(page).nth(2).locator(marker)).toBeVisible();

  // A URL Item's new link.
  await giveUrl(1);
  await expect(cards(page)).toHaveCount(3);
  await expect(marker).toHaveCount(3);
});

test("deletes with the Delete key and with the < control", async ({ page }) => {
  await add(page, "One\nTwo\nThree");
  await cards(page).nth(1).focus();
  await page.keyboard.press("Delete");
  await expect(titles(page)).toHaveText(["One", "Three"]);
  // The next Card takes the focus.
  await expect(cards(page).nth(1)).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(titles(page)).toHaveText(["One"]);

  await cards(page).hover();
  await cards(page).getByRole("button", { name: "Move to Pile" }).click();
  await expect(cards(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(titles(page)).toHaveText(["One"]);
});

test("/ searches, hiding other Cards, and Esc restores them", async ({
  page,
}) => {
  await add(page, threeLines);
  await page.keyboard.press("/");
  await expect(search(page)).toBeFocused();
  await page.keyboard.type("KNIGHT");
  await expect(titles(page)).toHaveText(["Hollow Knight"]);
  // The badge keeps the Rank on list.
  await expect(page.locator(".card .rank")).toHaveText(["#3"]);
  await page.keyboard.press("Escape");
  await expect(search(page)).toHaveValue("");
  await expect(titles(page)).toHaveText(threeTitles);
});

test("shows the compact face: the badge and the title", async ({ page }) => {
  await add(page, "Hades");
  await cards(page).dblclick();
  await page.getByRole("textbox", { name: "Note" }).fill("On sale");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("checkbox", { name: "Compact" }).check();
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(page.locator(".card .rank")).toBeVisible();
  await expect(noteIcon(page)).toBeHidden();
});

test("a single pasted line only fills the add box", async ({ page }) => {
  await paste(page, "Hades");
  await expect(addBox(page)).toHaveValue("Hades");
  await expect(cards(page)).toHaveCount(0);
});

test("the ✕ of the search box clears it, and shows only while it holds text", async ({
  page,
}) => {
  await paste(page, threeLines);
  await expect(titles(page)).toHaveText(threeTitles);
  const clear = page
    .getByRole("banner")
    .getByRole("button", { name: "Clear search" });
  await expect(clear).toHaveCount(0);

  await search(page).fill("hollow");
  await expect(titles(page)).toHaveText(["Hollow Knight"]);
  await clear.click();
  await expect(search(page)).toHaveValue("");
  await expect(search(page)).toBeFocused();
  await expect(titles(page)).toHaveText(threeTitles);
  await expect(clear).toHaveCount(0);
});

test("an edit that stops a Card matching the search closes the editor for good", async ({
  page,
}) => {
  await add(page, "Hades");
  await search(page).fill("hades");
  await cards(page).dblclick();
  await page.getByRole("textbox", { name: "Text" }).fill("Celeste");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(cards(page)).toHaveCount(0);
  await search(page).press("Escape");
  await expect(titles(page)).toHaveText(["Celeste"]);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("Esc on a focused Card clears the search, and the Card describes itself", async ({
  page,
}) => {
  await add(page, "Hades");
  await cards(page).press("Enter");
  await page.getByRole("textbox", { name: "Note" }).fill("On sale");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(cards(page)).toHaveAccessibleName("Hades");
  await expect(cards(page)).toHaveAccessibleDescription(/#1.*Note: On sale/);

  await search(page).fill("had");
  await cards(page).focus();
  await page.keyboard.press("Escape");
  await expect(search(page)).toHaveValue("");
});

test("Ctrl+Enter adds a Card and opens its editor, and the focus returns to the box", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await addBox(page).fill("Hades");
  await addBox(page).press("Control+Enter");
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(dialog.getByRole("textbox", { name: "Text" })).toHaveValue(
    "Hades",
  );
  await expect(addBox(page)).toHaveValue("");

  await dialog.getByRole("textbox", { name: "Note" }).fill("On sale");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(noteIcon(page)).toBeVisible();
  await expect(addBox(page)).toBeFocused();

  // The edit and the add are two operations, so two undos.
  await addBox(page).blur();
  await page.keyboard.press("Control+z");
  await expect(noteIcon(page)).toBeHidden();
  await expect(titles(page)).toHaveText(["Hades"]);
  await page.keyboard.press("Control+z");
  await expect(cards(page)).toHaveCount(0);

  // Cancel and Esc keep the Card and give the focus back.
  await addBox(page).fill("Celeste");
  await addBox(page).press("Meta+Enter");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(addBox(page)).toBeFocused();
  await addBox(page).fill("Hollow Knight");
  await addBox(page).press("Control+Enter");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(addBox(page)).toBeFocused();
  await expect(titles(page)).toHaveText(["Celeste", "Hollow Knight"]);
});

test("Ctrl+Enter on several lines, or on a line already on the Board, acts as Enter", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await addBox(page).fill("One\nTwo");
  await addBox(page).press("Control+Enter");
  await expect(titles(page)).toHaveText(["One", "Two"]);
  await expect(dialog).toBeHidden();

  // A line already on the Board gets the question, not an editor.
  await addBox(page).fill("https://example.org/celeste");
  await addBox(page).press("Enter");
  await addBox(page).fill("https://example.org/celeste/");
  await addBox(page).press("Control+Enter");
  await expect(page.locator(".question").getByRole("status")).toBeVisible();
  await expect(dialog).toBeHidden();
});
