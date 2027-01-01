import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { STACKED_FACE_CLASS } from "../src/stackedFace.ts";
import { dragTo } from "./pointer.ts";

/**
 * User flows of U36: a locked Board (SPEC §3.6). Each test restores a Backup whose open Board "Sale" has
 * the Lists "Buy" (Hades, Tunic) and "Later", and whose Board "Other" has "There". Celeste is in My pile.
 */
function backup(): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("u36"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): Id => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds[0]!;
  };
  const sale = step({ kind: "createBoard", name: "Sale" });
  const buy = step({ kind: "addList", boardId: sale, title: "Buy" });
  step({ kind: "addList", boardId: sale, title: "Later" });
  step({ kind: "addItemsFromLines", text: "Hades\nTunic", listId: buy });
  step({ kind: "addItemsFromLines", text: "Celeste" });
  const other = step({ kind: "createBoard", name: "Other" });
  step({ kind: "addList", boardId: other, title: "There" });
  return toBackup(state);
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "sale.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup()),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(list(page, "Later")).toBeVisible();
}

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const card = (page: Page, title: string) =>
  page.locator(".board .card", { hasText: title });
const row = (page: Page, title: string) =>
  page.locator("li.item", { hasText: title });
const titles = (page: Page) => page.locator(".board .card .title");
const lock = (page: Page) => page.getByRole("button", { name: "Lock board" });
const lists = (page: Page) =>
  page
    .locator("section.list")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));

test("a locked Board takes no change by mouse, keyboard or drag until it is unlocked", async ({
  page,
}) => {
  await open(page);
  await expect(row(page, "Celeste")).toBeVisible();
  await lock(page).click();
  await expect(lock(page)).toHaveAttribute("aria-pressed", "true");
  await expect(lock(page)).toHaveText("🔒 Locked");

  // The controls that would change it are gone.
  await expect(page.getByRole("button", { name: /^List menu/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /^Add card/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "+ Add list" })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1 }).getByRole("button"),
  ).toHaveCount(0);

  const hades = card(page, "Hades");
  await hades.hover();
  await expect(hades.locator(".delete")).toBeHidden();
  // Forced, as Playwright waits for what is aria-disabled to be enabled.
  await hades.locator(".rank").click({ force: true });
  await hades.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await hades.focus();
  for (const key of ["Space", "Enter", "Delete", "Control+Delete"])
    await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await dragTo(page, hades, list(page, "Later"));
  await dragTo(page, row(page, "Celeste"), list(page, "Later"));
  await dragTo(
    page,
    list(page, "Buy").locator("header .count"),
    list(page, "Later"),
    "after",
    "horizontal",
  );
  await expect(titles(page)).toHaveText(["Hades", "Tunic"]);
  await expect(hades.locator(".rank")).toHaveAttribute("aria-checked", "false");
  expect(await lists(page)).toEqual(["Buy", "Later"]);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // It stays locked after a reload, and what only chooses how it shows still works.
  await page.reload();
  await expect(lock(page)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  await expect(page.locator(".board")).toHaveClass(/compact/);
  await page.getByRole("searchbox", { name: "Search cards" }).fill("tun");
  await expect(titles(page)).toHaveText(["Tunic"]);
  await page.getByRole("searchbox", { name: "Search cards" }).fill("");

  await lock(page).click();
  await expect(lock(page)).toHaveText("🔓 Lock");
  await dragTo(page, card(page, "Hades"), list(page, "Later"));
  await expect(list(page, "Later").locator(".card")).toHaveCount(1);
  await dragTo(page, row(page, "Celeste"), list(page, "Later"));
  await expect(list(page, "Later").locator(".card")).toHaveCount(2);
});

test("a locked Board can't be deleted, renamed or changed from elsewhere", async ({
  page,
}) => {
  await open(page);
  await lock(page).click();

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete Sale" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Board settings: Sale" }).click();
  const settings = page.getByRole("dialog", { name: "Board settings" });
  await expect(settings.getByRole("textbox", { name: "Name" })).toBeDisabled();
  // How it shows can change.
  await settings.getByRole("radio", { name: "Teal" }).check();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".top-bar")).toHaveClass(/colored/);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("img", { name: "Locked" })).toHaveCount(1);
  await page.getByRole("button", { name: "Other", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Other");

  // No other Board can take a List now.
  await page.getByRole("button", { name: "List menu: There" }).click();
  await expect(
    page.getByRole("button", { name: "Move to another board…" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Deleting an Item with a Card there is refused, and says why.
  const hades = row(page, "Hades");
  await hades.hover();
  await hades.getByRole("button", { name: "Delete item" }).click();
  await hades.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The Board “Sale” is locked",
  );
  await expect(hades).toBeVisible();
  await expect(
    hades.getByRole("button", { name: "Delete item" }),
  ).toBeFocused();
});

test("a Card keeps the focus when deleting its Item is refused", async ({
  page,
}) => {
  await open(page);
  await lock(page).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Other", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Add card to There" });
  await box.fill("Ori");
  await box.press("Enter");
  await dragTo(page, row(page, "Hades"), list(page, "There"), "before");
  await expect(list(page, "There").locator(".card")).toHaveCount(2);

  const hades = card(page, "Hades");
  await hades.focus();
  await page.keyboard.press("Control+Delete");
  await expect(page.getByRole("alert")).toContainText(
    "The Board “Sale” is locked",
  );
  await expect(hades).toBeFocused();
});

test("a List stays, and its menu keeps the focus, when deleting its Items is refused", async ({
  page,
}) => {
  await open(page);
  await lock(page).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Other", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Add card to There" });
  await box.fill("Ori");
  await box.press("Enter");
  await dragTo(page, row(page, "Hades"), list(page, "There"), "before");
  await expect(list(page, "There").locator(".card")).toHaveCount(2);

  const menu = page.getByRole("button", { name: "List menu: There" });
  await menu.click();
  await page.getByRole("button", { name: "Delete list…" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete “There”" });
  await expect(dialog).toContainText("also deletes 1 Card in other Lists");
  await dialog.getByRole("button", { name: "Delete Items" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "The Board “Sale” is locked",
  );
  await expect(list(page, "There").locator(".card")).toHaveCount(2);
  await expect(menu).toBeFocused();
});

test("on a locked Board a Placed row still says that a click finds its Card, and Alt+arrows stay in the app", async ({
  page,
}) => {
  await open(page);
  await lock(page).click();
  await page.getByRole("checkbox", { name: /show placed/i }).check();
  await expect(row(page, "Hades")).toHaveCSS("cursor", "pointer");
  await expect(row(page, "Celeste")).toHaveCSS("cursor", "default");

  const prevented = await list(page, "Buy")
    .getByRole("button", { name: "Collapse list" })
    .evaluate(
      (button) =>
        !button.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowLeft",
            altKey: true,
            bubbles: true,
            cancelable: true,
          }),
        ),
    );
  expect(prevented).toBe(true);
  expect(await lists(page)).toEqual(["Buy", "Later"]);
});

test("undo unlocks the Board before it takes back what came before", async ({
  page,
}) => {
  await open(page);
  await card(page, "Hades").focus();
  await page.keyboard.press("Space");
  const rank = card(page, "Hades").locator(".rank");
  await expect(rank).toHaveAttribute("aria-checked", "true");
  await lock(page).click();
  await page.keyboard.press("Control+z");
  await expect(lock(page)).toHaveAttribute("aria-pressed", "false");
  await expect(rank).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Control+z");
  await expect(rank).toHaveAttribute("aria-checked", "false");
});

test("a locked Board's Cards offer neither the Type? chip nor the editor behind no preview", async ({
  page,
}) => {
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        url.endsWith("/recipe")
          ? { title: "Soup", pageType: "Recipe", fetchedAt: Date.now() }
          : { error: "Unknown" },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
  await open(page);
  const box = page.getByRole("textbox", { name: "Add card to Later" });
  await box.fill("https://page.example/recipe\nhttps://page.example/none");
  await box.press("Enter");
  const chip = page.locator(".board .type-chip");
  const noPreview = page.locator(".board .nopreview");
  await expect(chip).toHaveCount(1);
  await expect(noPreview).toHaveRole("button");

  await lock(page).click();
  await expect(chip).toHaveCount(0);
  await expect(noPreview).toHaveRole("img");
  await expect(noPreview).toHaveText("no preview");
});

test("a locked Board's Cards keep no room for the control they don't have", async ({
  page,
}) => {
  await open(page);
  const hades = card(page, "Hades");
  await hades.dblclick();
  await page.getByRole("textbox", { name: "Price", exact: true }).fill("17.99");
  await page.getByRole("button", { name: "Save" }).click();

  /** The room right of the last text of a Card: its Price, or its marks when it has none. */
  const room = (title: string, part: string) =>
    card(page, title)
      .locator(part)
      .evaluate((node) => parseFloat(getComputedStyle(node).paddingRight));
  /** Checks the Card with a Price and the one without, on the open Board and then on the locked one. */
  const checkFace = async (stacked = false) => {
    // The title's line of a stacked Card keeps clear of the control even when the Card has a Price under it.
    const parts: [string, string][] = [
      ["Hades", ".price"],
      // A Plain-text Card: its marks, at the end of the title's line (§5.6.4).
      ["Tunic", ".details"],
      ...(stacked ? [["Hades", ".details"] as [string, string]] : []),
    ];
    for (const part of parts) expect(await room(...part)).toBeGreaterThan(0);
    await lock(page).click();
    for (const part of parts) expect(await room(...part)).toBe(0);
    await lock(page).click();
    for (const part of parts) expect(await room(...part)).toBeGreaterThan(0);
  };

  await checkFace();

  const compact = page.getByRole("checkbox", { name: "Compact view" });
  await compact.check();
  await checkFace();
  await compact.uncheck();

  // The stacked face of a narrow Column (§7.1), which comes a moment after the resize.
  await page
    .getByRole("separator", { name: "Resize column Buy" })
    .press("Home");
  await expect(
    page.locator(`.${STACKED_FACE_CLASS} .card`, { hasText: "Hades" }),
  ).toBeVisible();
  await checkFace(true);
});
