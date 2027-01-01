import { expect, type Page } from "@playwright/test";
import { STARTER_BOARD_NAME, STARTER_LIST_TITLE } from "../src/names.ts";

/** The open Board's name in the top bar, which opens the list of the Boards (§7.1). */
export const boardPicker = (page: Page) =>
  page.getByRole("heading", { level: 1 }).getByRole("button");

/** The 🔒 beside the open Board's name while it is locked (§3.6). */
export const lockSign = (page: Page) =>
  page.getByRole("heading", { level: 1 }).getByRole("img", { name: "Locked" });

/** Locks the open Board, or unlocks it, in the Board picker (§3.6), and closes the picker. */
export async function toggleLock(page: Page): Promise<void> {
  const sign = lockSign(page);
  const signs = await sign.count();
  await boardPicker(page).click();
  await page
    .locator("li", { has: page.locator('[aria-current="true"]') })
    .getByRole("button", { name: /^Lock board: / })
    .click();
  await expect(sign).toHaveCount(1 - signs);
  await page.keyboard.press("Escape");
}

/**
 * Takes a fresh app's starter Board (§3.1) as a test's own: renames it to `name` and deletes its empty
 * List, so that the test adds the Lists it needs, as it would on a Board it created.
 */
export async function startOnBoard(page: Page, name: string): Promise<void> {
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(STARTER_BOARD_NAME);
  await boardPicker(page).click();
  await page.getByRole("button", { name: /^Board settings: / }).click();
  const field = page.getByRole("dialog").getByLabel("Name", { exact: true });
  await field.fill(name);
  await field.press("Enter");
  await expect(heading).toHaveText(name);
  await page
    .getByRole("button", { name: `List menu: ${STARTER_LIST_TITLE}` })
    .click();
  await page.getByRole("button", { name: "Delete list" }).click();
  await expect(page.getByText("This board has no lists yet.")).toBeVisible();
  // Away from where the first List will be, so that no hover cue sits on what the test adds next.
  await page.mouse.move(0, 0);
}
