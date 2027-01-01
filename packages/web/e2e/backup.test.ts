import { readFile } from "node:fs/promises";
import { version } from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { boardPicker, startOnBoard, toggleLock } from "./start.ts";
import { STARTER_BOARD_NAME } from "../src/names.ts";

/** User flows of B7: Backup, Restore, Export and About (SPEC §11.2, §11.4, §11.5). */

const mainMenu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });
const boardName = (page: Page) => page.getByRole("heading", { level: 1 });
const lists = (page: Page) => page.getByRole("main").getByRole("heading");

async function createBoardWithList(page: Page): Promise<void> {
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
}

/** Picks a command of the main menu or the Board picker and returns the file it downloads. */
async function downloadFrom(
  page: Page,
  command: string,
  menu = mainMenu(page),
): Promise<{ name: string; text: string }> {
  await menu.click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: command }).click();
  const download = await pending;
  const text = await readFile(await download.path(), "utf8");
  return { name: download.suggestedFilename(), text };
}

async function pickBackup(page: Page, name: string, text: string) {
  await mainMenu(page).click();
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
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Delete Games" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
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

test("exports the open Board as markdown and as text, a locked one too", async ({
  page,
}) => {
  await createBoardWithList(page);
  await toggleLock(page);
  expect(
    await downloadFrom(page, "Export board: Markdown", boardPicker(page)),
  ).toEqual({
    name: "Games.md",
    text: "# Games\n\n## Next\n",
  });
  expect(
    await downloadFrom(page, "Export board: Text", boardPicker(page)),
  ).toEqual({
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
    // The answer is asked once and stored, so start over with no data, once the app has opened it.
    await expect(boardName(page)).toHaveText(STARTER_BOARD_NAME);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase("sortpile").onsuccess = resolve;
        }),
    );
    await page.reload();
    const about = page.getByRole("dialog", { name: "About sortpile" });
    const notice = about.getByText("Download a backup regularly.");
    // The panel reads the answer as it opens, which may be before it is stored: open it again.
    await expect(async () => {
      await page.keyboard.press("Escape");
      await mainMenu(page).click();
      await page.getByRole("button", { name: "About" }).click();
      await expect(about).toContainText(`Version ${version}.`);
      if (granted) await expect(notice).toBeHidden();
      else await expect(notice).toBeVisible({ timeout: 1000 });
    }).toPass();
  });
}

test("the Restore dialog stays while storing, then gives the focus back", async ({
  page,
}) => {
  await createBoardWithList(page);
  const backup = await downloadFrom(page, "Download backup");
  await pickBackup(page, backup.name, backup.text);

  // A transaction of our own, kept busy, so that the Restore has to wait for it.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("sortpile");
      request.onsuccess = () => resolve(request.result);
    });
    const meta = db
      .transaction(Array.from(db.objectStoreNames), "readwrite")
      .objectStore("meta");
    const hold = () => {
      if (!("release" in window)) meta.get("settings").onsuccess = hold;
    };
    hold();
  });

  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  await page.evaluate(() => Object.assign(window, { release: true }));
  await expect(dialog).toBeHidden();
  await expect(mainMenu(page)).toBeFocused();
});

test("closing About gives the focus back to the main menu", async ({
  page,
}) => {
  await mainMenu(page).click();
  await page.getByRole("button", { name: "About" }).click();
  await page.keyboard.press("Escape");
  await expect(mainMenu(page)).toBeFocused();
});

test("About credits TMDB and links to IsThereAnyDeal, as their terms ask (§1.3)", async ({
  page,
}) => {
  await mainMenu(page).click();
  await page.getByRole("button", { name: "About" }).click();
  const about = page.getByRole("dialog", { name: "About sortpile" });
  await expect(about.getByRole("img", { name: "TMDB" })).toBeVisible();
  await expect(
    about.getByRole("link", { name: "IsThereAnyDeal" }),
  ).toHaveAttribute("href", "https://isthereanydeal.com/");
});
