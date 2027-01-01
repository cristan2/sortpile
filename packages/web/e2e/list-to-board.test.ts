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
import { boardPicker } from "./start.ts";

/**
 * User flows of L1: moving a List to another Board (SPEC §3.2, §3.4, §5.6.4). Each test restores a Backup
 * whose open Board "Games" has the Lists "RPGs" (Hades, Tunic), stacked over "Puzzles", and "Next", and
 * whose Board "Backlog" has the List "Old", which holds the same Hades Item.
 */

function backup(boards: "both" | "one" = "both"): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("l1"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const games = step({ kind: "createBoard", name: "Games" })[0]!;
  const [rpgs, column] = step({
    kind: "addList",
    boardId: games,
    title: "RPGs",
  }) as [Id, Id];
  const puzzles = step({
    kind: "addList",
    boardId: games,
    title: "Puzzles",
  })[0]!;
  step({ kind: "addList", boardId: games, title: "Next" });
  step({
    kind: "moveList",
    listId: puzzles,
    toColumnId: column,
    toIndex: 1,
  });
  const hades = step({
    kind: "addItemsFromLines",
    text: "Hades\nTunic",
    listId: rpgs,
  })[0]!;
  if (boards === "both") {
    const backlog = step({ kind: "createBoard", name: "Backlog" })[0]!;
    const old = step({ kind: "addList", boardId: backlog, title: "Old" })[0]!;
    step({ kind: "placeItem", itemId: hades, listId: old, index: 0 });
  }
  return toBackup(state);
}

async function restore(page: Page, text: string): Promise<void> {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "games.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
}

async function open(page: Page, text = backup()): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await restore(page, text);
  await expect(list(page, "Next")).toBeVisible();
}

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const titles = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card .title");
const notice = (page: Page) => page.locator(".notice");
const entry = (page: Page) =>
  page.getByRole("button", { name: "Move to another board…" });
const layout = (page: Page) =>
  page
    .locator(".column")
    .evaluateAll((nodes) =>
      nodes.map((node) =>
        [...node.querySelectorAll("section.list")]
          .map((s) => s.getAttribute("aria-label"))
          .join(","),
      ),
    );

async function openMenu(page: Page, title: string): Promise<void> {
  await page
    .getByRole("button", { name: `List menu: ${title}`, exact: true })
    .click();
}

async function moveTo(page: Page, title: string, board: string) {
  await openMenu(page, title);
  await entry(page).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: board, exact: true })
    .click();
}

async function openBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await page.keyboard.press("Escape");
}

test("a List moves to the end of another Board, this one stays open, and one undo brings it back", async ({
  page,
}) => {
  await open(page);
  expect(await layout(page)).toEqual(["RPGs,Puzzles", "Next"]);

  // Cancel and Esc change nothing.
  const dialog = page.getByRole("dialog", { name: "Move “RPGs” to" });
  await openMenu(page, "RPGs");
  await entry(page).click();
  await expect(dialog.getByRole("listitem")).toHaveText(["Backlog"]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await openMenu(page, "RPGs");
  await entry(page).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await layout(page)).toEqual(["RPGs,Puzzles", "Next"]);

  await moveTo(page, "RPGs", "Backlog");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Games");
  expect(await layout(page)).toEqual(["Puzzles", "Next"]);
  await expect(notice(page)).toContainText(
    "Moved RPGs to Backlog. 1 of its Cards was already on that Board, and now shows twice.",
  );
  await expect(
    list(page, "Puzzles").getByRole("button", { name: "Puzzles", exact: true }),
  ).toBeFocused();

  await page.keyboard.press("Control+z");
  await expect(notice(page)).toBeHidden();
  expect(await layout(page)).toEqual(["RPGs,Puzzles", "Next"]);
  await expect(titles(page, "RPGs")).toHaveText(["Hades", "Tunic"]);

  await page.keyboard.press("Control+y");
  expect(await layout(page)).toEqual(["Puzzles", "Next"]);
  await openBoard(page, "Backlog");
  expect(await layout(page)).toEqual(["Old", "RPGs"]);
  await expect(titles(page, "RPGs")).toHaveText(["Hades", "Tunic"]);
});

test("both Cards of one Item show ⧉ with the other's List, also after a Backup and Restore", async ({
  page,
}) => {
  await open(page);
  await moveTo(page, "RPGs", "Backlog");
  await openBoard(page, "Backlog");
  await expect(notice(page)).toBeHidden();
  const marker = (title: string) => list(page, title).locator(".repeated");
  const check = async () => {
    await expect(marker("Old")).toHaveCount(1);
    await expect(marker("Old")).toHaveAttribute(
      "title",
      "also on this Board, in: RPGs",
    );
    await expect(marker("RPGs")).toHaveCount(1);
    await expect(marker("RPGs")).toHaveAccessibleName(
      "Also on this Board, in: Old",
    );
  };
  await check();
  // Whole on a Card of one line of text, which clips what is outside it, on both faces.
  const whole = async () => {
    const card = (await list(page, "Old").locator(".card").boundingBox())!;
    const mark = (await marker("Old").boundingBox())!;
    expect(mark.y).toBeGreaterThanOrEqual(card.y);
    expect(mark.y + mark.height).toBeLessThanOrEqual(card.y + card.height);
    const title = (await titles(page, "Old").boundingBox())!;
    expect(mark.x).toBeGreaterThanOrEqual(title.x + title.width);
  };
  const phone = async () => {
    await page.setViewportSize({ width: 390, height: 780 });
    await expect(page.locator("html[data-phone]")).toHaveCount(1);
    await whole();
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(page.locator("html[data-phone]")).toHaveCount(0);
  };
  await whole();
  await phone();
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  await whole();
  await phone();
  await page.getByRole("checkbox", { name: "Compact view" }).uncheck();

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  await page.keyboard.press("Escape");
  await restore(page, Buffer.concat(chunks).toString("utf8"));
  await check();

  // With one of the two gone, the other is an ordinary Card.
  await list(page, "Old").locator(".card").focus();
  await page.keyboard.press("Delete");
  await expect(marker("RPGs")).toHaveCount(0);
});

test("a Board's Lists can all leave; the message can be dismissed, and goes with the next operation", async ({
  page,
}) => {
  await open(page);
  await moveTo(page, "Next", "Backlog");
  await expect(notice(page)).toContainText("Moved Next to Backlog.");
  await notice(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page)).toBeHidden();

  await moveTo(page, "Puzzles", "Backlog");
  await expect(notice(page)).toBeVisible();
  await titles(page, "RPGs").first().click();
  await page.keyboard.press("Space");
  await expect(notice(page)).toBeHidden();

  await moveTo(page, "RPGs", "Backlog");
  await expect(page.getByText("This board has no lists yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "+ Add list" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "New list title" }).fill("Fresh");
  await page.keyboard.press("Enter");
  await expect(list(page, "Fresh")).toBeVisible();
});

test("a Restore takes the message with the data it was about", async ({
  page,
}) => {
  await open(page);
  await moveTo(page, "RPGs", "Backlog");
  await expect(notice(page)).toBeVisible();
  await restore(page, backup());
  expect(await layout(page)).toEqual(["RPGs,Puzzles", "Next"]);
  await expect(notice(page)).toBeHidden();
});

test("the List menu offers no other Board when there is none", async ({
  page,
}) => {
  await open(page, backup("one"));
  await openMenu(page, "RPGs");
  await expect(page.getByRole("button", { name: "Delete list" })).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
});
