import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/** User flows of M1: a Source from a text file (SPEC §6 `text-file`), and its refresh by a newer one (§4.4). */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");

const textFile = (name: string, content: string | Buffer) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(content),
});
type Upload = ReturnType<typeof textFile>;

async function openDialog(page: Page) {
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Source" })
    .selectOption("text-file");
  return dialog;
}

async function refreshFrom(page: Page, name: string, file: Upload) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Pile menu: ${name}` }).click();
  await page.getByRole("button", { name: "Refresh from a text file…" }).click();
  await (await chooser).setFiles(file);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
});

test("adds a Pile from a text file and refreshes it from a newer one, without sending the file", async ({
  page,
}) => {
  const sent: string[] = [];
  page.on("request", (request) =>
    sent.push(`${request.url()} ${request.postData() ?? ""}`),
  );
  await page.route("**/api/previews", (route) =>
    route.fulfill({ json: { previews: {} } }),
  );

  const dialog = await openDialog(page);
  const add = dialog.getByRole("button", { name: "Add pile" });
  await expect(add).toBeDisabled();
  await dialog
    .getByLabel("one link or title per line")
    .setInputFiles(
      textFile(
        "secret-list.txt",
        "Alpha\n\n  https://example.com/bravo\nCharlie\nAlpha\n",
      ),
    );
  // The repeated line is one Item.
  await expect(dialog.getByRole("status")).toHaveText("3 Items in this file");
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
    "secret-list",
  );
  await add.click();
  await expect(dialog).toHaveCount(0);
  await expect(rowTitles(page)).toHaveText([
    "Alpha",
    /example\.com\/bravo/,
    "Charlie",
  ]);

  // Another name, UTF-16 as Windows PowerShell writes it: one Item gone, one new, the others reordered.
  await refreshFrom(
    page,
    "secret-list",
    textFile(
      "other-name.txt",
      Buffer.from("\ufeffCharlie\r\nDelta\r\nAlpha\r\n", "utf16le"),
    ),
  );
  await expect(rowTitles(page)).toHaveText(["Charlie", "Delta", "Alpha"]);
  await expect(pile(page, "secret-list")).toContainText("Refreshed ");
  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText([
    "Alpha",
    /example\.com\/bravo/,
    "Charlie",
  ]);

  // The page of a link is asked for, so requests were seen: none holds a line of text or a file's name.
  await expect
    .poll(() => sent.some((request) => request.includes("example.com/bravo")))
    .toBe(true);
  expect(
    sent.filter((request) =>
      /Alpha|Charlie|Delta|secret-list|other-name/.test(request),
    ),
  ).toEqual([]);

  // Automatic refresh is for Sources that can be fetched; the settings say which file it came from.
  await page.getByRole("button", { name: "Pile menu: secret-list" }).click();
  await page.getByRole("button", { name: "Settings…" }).click();
  await expect(dialog).toContainText("Added from: secret-list.txt");
  await expect(
    dialog.getByRole("checkbox", { name: "Refresh automatically" }),
  ).toHaveCount(0);
});

test("refuses an empty or a binary file, and keeps the Pile", async ({
  page,
}) => {
  const binary = textFile("photo.txt", Buffer.from([0x89, 0x50, 0, 1, 2]));
  const empty = textFile("list.txt", "\n \n");
  const good = textFile("list.txt", "Alpha\nBravo");

  const dialog = await openDialog(page);
  const input = dialog.getByLabel("one link or title per line");
  await input.setInputFiles(binary);
  await expect(dialog.getByRole("alert")).toContainText(
    "This file isn't readable as text. Save your list as",
  );
  await input.setInputFiles(empty);
  await expect(dialog.getByRole("alert")).toContainText(
    "This file has no lines to import.",
  );
  await expect(dialog.getByRole("button", { name: "Add pile" })).toBeDisabled();
  await input.setInputFiles(good);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add pile" }).click();
  await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);

  for (const [file, message] of [
    [empty, "This file has no lines to import."],
    [binary, "This file isn't readable as text."],
  ] as const) {
    await refreshFrom(page, "list", file);
    await expect(pile(page, "list").getByRole("alert")).toContainText(message);
    await expect(rowTitles(page)).toHaveText(["Alpha", "Bravo"]);
  }

  // A file that works takes the message away.
  await refreshFrom(page, "list", textFile("list.txt", "Bravo"));
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
  await expect(pile(page, "list").getByRole("alert")).toHaveCount(0);
});

test("its Type is for the lines that don't say what they are", async ({
  page,
}) => {
  await page.route("**/api/previews", (route) =>
    route.fulfill({ json: { previews: {} } }),
  );
  await page.route("**/api/catalog/match", (route) =>
    route.fulfill({ status: 500 }),
  );
  const dialog = await openDialog(page);
  await dialog
    .getByLabel("one link or title per line")
    .setInputFiles(
      textFile("games.txt", "Hades\nhttps://letterboxd.com/film/heat-1995/"),
    );
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("game");
  await dialog.getByRole("button", { name: "Add pile" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  /** Places the Item and double-clicks a part of its Card that is no link. */
  const edit = async (text: string, part: string) => {
    await panel(page).locator(".items > .item", { hasText: text }).focus();
    await page.keyboard.press("ArrowRight");
    await page
      .getByRole("region", { name: "Next", exact: true })
      .locator(".cards > .card", { hasText: text })
      .locator(part)
      .dblclick();
  };
  // The Card editor has no Type for plain text, but a game alone has a completion time.
  const time = dialog.getByRole("textbox", { name: "Your time in hours" });
  await edit("Hades", ".title");
  await expect(time).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await edit("letterboxd", ".details");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await expect(time).toHaveCount(0);
});
