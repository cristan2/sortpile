import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/** User flows of B7: Backup, Restore, Export and About (SPEC §11.2, §11.4, §11.5). */

const boardsMenu = (page: Page) =>
  page.getByRole("button", { name: "Boards", exact: true });
const boardName = (page: Page) => page.getByRole("heading", { level: 1 });
const lists = (page: Page) => page.getByRole("main").getByRole("heading");

async function createBoardWithList(page: Page): Promise<void> {
  const field = page.getByRole("textbox", { name: "Board name" });
  await field.fill("Games");
  await field.press("Enter");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
}

/** Picks a command of the boards menu and returns the file it downloads. */
async function downloadFrom(
  page: Page,
  command: string,
): Promise<{ name: string; text: string }> {
  await boardsMenu(page).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: command }).click();
  const download = await pending;
  const text = await readFile(await download.path(), "utf8");
  return { name: download.suggestedFilename(), text };
}

async function pickBackup(page: Page, name: string, text: string) {
  await boardsMenu(page).click();
  const pending = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await pending
  ).setFiles({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}

async function deleteBoard(page: Page): Promise<void> {
  await boardsMenu(page).click();
  await page.getByRole("button", { name: "Delete Games" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  // Not Esc: the empty state's name field has the focus and keeps it to itself.
  await boardsMenu(page).click();
}

const empty = (page: Page) =>
  page.getByRole("heading", { name: "Create your first board" });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("restores a Backup over wiped data, after asking", async ({ page }) => {
  await createBoardWithList(page);
  const backup = await downloadFrom(page, "Download backup");
  expect(backup.name).toMatch(/^sortpile-backup-\d{4}-\d{2}-\d{2}\.json$/);

  await deleteBoard(page);
  await expect(empty(page)).toBeVisible();

  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await pickBackup(page, backup.name, backup.text);
  await expect(dialog).toContainText("All current data will be replaced");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(empty(page)).toBeVisible();

  await pickBackup(page, backup.name, backup.text);
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
  await expect(boardName(page)).toHaveText("Games");
  await expect(lists(page)).toHaveText(["Next"]);

  // The history is cleared: undo does not bring the wiped state back.
  await page.keyboard.press("Control+z");
  await expect(boardName(page)).toHaveText("Games");

  await page.reload();
  await expect(boardName(page)).toHaveText("Games");
  await expect(lists(page)).toHaveText(["Next"]);
});

test("refuses a file that is not a Backup", async ({ page }) => {
  await createBoardWithList(page);
  await pickBackup(page, "notes.json", "{}");
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await expect(dialog).toContainText("not a sortpile backup");
  await expect(
    dialog.getByRole("button", { name: "Replace all data" }),
  ).toBeHidden();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(boardName(page)).toHaveText("Games");
});

test("exports the open Board as markdown and as text", async ({ page }) => {
  await createBoardWithList(page);
  expect(await downloadFrom(page, "Export board: Markdown")).toEqual({
    name: "Games.md",
    text: "# Games\n\n## Next\n",
  });
  expect(await downloadFrom(page, "Export board: Text")).toEqual({
    name: "Games.txt",
    text: "Games\n\nNext\n",
  });
});

for (const granted of [false, true]) {
  test(`About ${granted ? "has no" : "shows the"} persistence notice when persistence was ${granted ? "granted" : "refused"}`, async ({
    page,
  }) => {
    await page.addInitScript((answer) => {
      navigator.storage.persist = async () => answer;
    }, granted);
    // The answer is asked once and stored, so start over with no data.
    await page.evaluate(() => indexedDB.deleteDatabase("sortpile"));
    await page.reload();
    await boardsMenu(page).click();
    await page.getByRole("button", { name: "About" }).click();
    const about = page.getByRole("dialog", { name: "About sortpile" });
    await expect(about).toContainText("Version");
    const notice = about.getByText("Download a backup regularly.");
    if (granted) await expect(notice).toBeHidden();
    else await expect(notice).toBeVisible();
  });
}
