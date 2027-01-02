import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
  type SourceRow,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { toggleLock } from "./start.ts";

/**
 * User flows of B11: "Add 5 to list…" (SPEC §7.2). Each test restores a Backup of a Board "Games" with the
 * Lists "RPGs" (holding Zelda) and "Later". My pile holds Zelda, which is Placed, "Rpg 1" to "Rpg 5" and,
 * between them, "Other 1" to "Other 18". The Sources "Backlog" and "Shelf" hold 212 games: "Backlog" the
 * 210 "Game" texts and two links to one game, which are Duplicates, and "Shelf" one of those links again.
 */

const GAMES = 210;
const RPGS = 5;
const OTHERS = 18;
const pad = (n: number) => String(n).padStart(3, "0");
const STEAM = "https://example.com/game-on-steam";
const GOG = "https://example.com/game-on-gog";
const catalogEntry = {
  catalog: "igdb",
  id: "1",
  url: "https://www.igdb.com/games/twice",
} as const;

function backup(): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("b11"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const boardId = step({ kind: "createBoard", name: "Games" })[0]!;
  const rpgs = step({ kind: "addList", boardId, title: "RPGs" })[0]!;
  step({ kind: "addList", boardId, title: "Later" });
  step({ kind: "addItemsFromLines", text: "Zelda", listId: rpgs });
  const lines = Array.from({ length: OTHERS }, (_, i) => `Other ${i + 1}`);
  // Every third line or so, so that the filtered ones aren't next to each other.
  for (let i = RPGS; i > 0; i--) lines.splice((i - 1) * 3, 0, `Rpg ${i}`);
  step({ kind: "addItemsFromLines", text: lines.join("\n") });
  const source = (name: string, rows: SourceRow[]) =>
    step({
      kind: "addSource",
      source: { kind: "fake", name, config: {} },
      rows,
    });
  source("Backlog", [
    ...Array.from({ length: GAMES }, (_, i) => ({
      text: `Game ${pad(i + 1)}`,
    })),
    { targetUrl: STEAM, catalogEntry },
    { targetUrl: GOG, catalogEntry },
  ]);
  source("Shelf", [{ targetUrl: GOG, catalogEntry }]);
  return toBackup(state);
}

async function open(page: Page): Promise<void> {
  // No test here needs the server, and the made-up links must not be looked up.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "games.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup()),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(list(page, "Later")).toBeVisible();
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cards = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const addButton = (page: Page) =>
  panel(page).getByRole("button", { name: /^Add \d+ to list…$/ });
const popup = (page: Page) => page.getByRole("menu");
const choice = (page: Page, name: string) =>
  popup(page).getByRole("menuitem", { name });
const titleField = (page: Page) =>
  popup(page).getByRole("textbox", { name: "New list title" });
const myPile = (page: Page) =>
  panel(page).getByRole("region", { name: "My pile", exact: true });
const notice = (page: Page) => page.locator(".notice span");
const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true });
const searchAll = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "Search all piles" });
const results = (page: Page) =>
  panel(page).getByRole("region", { name: "Search results" });

const rpgTitles = Array.from({ length: RPGS }, (_, i) => `Rpg ${i + 1}`);

test("adds what the open Pile shows to a List, in the order shown, as one step", async ({
  page,
}) => {
  await open(page);
  await expect(addButton(page)).toHaveText(`Add ${RPGS + OTHERS} to list…`);
  await myPile(page)
    .getByRole("searchbox", { name: "Search My pile" })
    .fill("rpg");
  await expect(addButton(page)).toHaveText("Add 5 to list…");
  await myPile(page)
    .getByLabel("Sort My pile")
    .selectOption({ label: "Title Z–A" });

  await addButton(page).click();
  await expect(popup(page)).toContainText("Add 5 to");
  await expect(popup(page).getByRole("menuitem")).toHaveText([
    /RPGs/,
    /Later/,
    /New list…/,
  ]);
  await choice(page, "RPGs").click();

  await expect(cards(page, "RPGs")).toHaveText([
    "Zelda",
    ...rpgTitles.toReversed(),
  ]);
  await expect(notice(page)).toHaveText("Added 5 Items to RPGs.");
  await expect(addButton(page)).toHaveCount(0);
  await expect(myPile(page).locator("button.header")).toBeFocused();
  // The search and the sort stay.
  await expect(
    myPile(page).getByRole("searchbox", { name: "Search My pile" }),
  ).toHaveValue("rpg");

  await undo(page).click();
  await expect(cards(page, "RPGs")).toHaveText(["Zelda"]);
  await expect(addButton(page)).toHaveText("Add 5 to list…");
});

test("adds every match of the search of all Piles, once for each game", async ({
  page,
}) => {
  await open(page);
  await searchAll(page).fill("game");
  // 212 matches in Backlog and one in Shelf. Three of them are one game: Duplicates.
  await expect(results(page).locator(".note")).toHaveText("213 found");
  await expect(
    results(page).getByRole("button", { name: /^Show all/ }),
  ).toBeVisible();
  await expect(addButton(page)).toHaveText(`Add ${GAMES + 1} to list…`);

  // A collapsed Pile's matches are still added.
  await results(page)
    .getByRole("region", { name: "Found in Backlog" })
    .locator("button.header")
    .click();
  await addButton(page).click();
  await choice(page, "Later").click();

  await expect(cards(page, "Later")).toHaveCount(GAMES + 1);
  await expect(cards(page, "Later").first()).toHaveText("Game 001");
  await expect(notice(page)).toHaveText(
    `Added ${GAMES + 1} Items to Later. 2 Duplicates were left out.`,
  );
  await expect(results(page)).toBeFocused();
  await expect(searchAll(page)).toHaveValue("game");
  await expect(addButton(page)).toHaveCount(0);

  await undo(page).click();
  await expect(cards(page, "Later")).toHaveCount(0);
});

test("makes a new List by keyboard alone, undone with its Cards", async ({
  page,
}) => {
  await open(page);
  await myPile(page)
    .getByRole("searchbox", { name: "Search My pile" })
    .fill("rpg");
  await addButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(choice(page, "RPGs")).toBeFocused();
  // The third choice is "New list…".
  await page.keyboard.press("3");
  await expect(titleField(page)).toBeFocused();
  await expect(titleField(page)).toHaveValue("");
  // An empty title does nothing.
  await page.keyboard.press("Enter");
  await expect(titleField(page)).toBeFocused();
  // Digits, W and S are typed.
  await page.keyboard.type("ws 12");
  await expect(titleField(page)).toHaveValue("ws 12");
  await page.keyboard.press("Enter");

  await expect(popup(page)).toHaveCount(0);
  await expect(cards(page, "ws 12")).toHaveText(rpgTitles);
  await expect(notice(page)).toHaveText("Added 5 Items to ws 12.");
  await expect(myPile(page).locator("button.header")).toBeFocused();

  await page.keyboard.press("Control+z");
  await expect(list(page, "ws 12")).toHaveCount(0);
  await expect(cards(page, "RPGs")).toHaveText(["Zelda"]);
  await page.keyboard.press("Control+y");
  await expect(cards(page, "ws 12")).toHaveText(rpgTitles);
});

test("Esc cancels, from the Lists and from the title", async ({ page }) => {
  await open(page);
  await addButton(page).click();
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(addButton(page)).toBeFocused();

  await addButton(page).click();
  await choice(page, "New list…").click();
  await page.keyboard.type("Nope");
  // A click in the field stays there.
  await titleField(page).click();
  await expect(titleField(page)).toBeFocused();
  // A selection dragged out of it cancels nothing.
  const field = (await titleField(page).boundingBox())!;
  await page.mouse.move(field.x + 30, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(900, 400);
  await page.mouse.up();
  await expect(titleField(page)).toHaveValue("Nope");
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(addButton(page)).toBeFocused();
  await expect(list(page, "Nope")).toHaveCount(0);
  await expect(cards(page, "RPGs")).toHaveText(["Zelda"]);
});

test("is not there on a locked Board, or with nothing to add", async ({
  page,
}) => {
  await open(page);
  await expect(addButton(page)).toHaveCount(1);
  await toggleLock(page);
  await expect(addButton(page)).toHaveCount(0);
  await searchAll(page).fill("game");
  await expect(results(page)).toBeVisible();
  await expect(addButton(page)).toHaveCount(0);
  await searchAll(page).fill("");
  await toggleLock(page);
  await expect(addButton(page)).toHaveCount(1);
  await myPile(page)
    .getByRole("searchbox", { name: "Search My pile" })
    .fill("zelda");
  await expect(addButton(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 700 }, hasTouch: true });

  test("adds to a new List", async ({ page }) => {
    await open(page);
    await myPile(page)
      .getByRole("searchbox", { name: "Search My pile" })
      .fill("rpg");
    await addButton(page).tap();
    await choice(page, "New list…").tap();
    await expect(titleField(page)).toBeInViewport({ ratio: 1 });
    await titleField(page).fill("Phone");
    await page.keyboard.press("Enter");
    await expect(cards(page, "Phone")).toHaveText(rpgTitles);
  });
});
