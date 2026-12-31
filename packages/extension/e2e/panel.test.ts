import {
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import type { BoardsCopy, Stored } from "../src/store/store.ts";
import { badge, clickIcon, LAMP, SORTPILE, test } from "./browser.ts";
import { Popup } from "./popup.ts";

const cards = (page: Page, list: string) =>
  page.getByRole("region", { name: list, exact: true }).locator(".card");

/** Opens sortpile with a second List, and the shop. The first List is the default one. */
async function open(
  context: BrowserContext,
  worker: Worker,
  settings: Partial<Stored> = {},
) {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  const copy = async () =>
    (await worker.evaluate(() => chrome.storage.local.get("boardsCopy")))[
      "boardsCopy"
    ] as BoardsCopy;
  await expect.poll(async () => (await copy())?.boards.length).toBe(1);
  const board = (await copy()).boards[0]!;
  const first = board.lists[0]!;
  await worker.evaluate((stored) => chrome.storage.local.set(stored), {
    defaults: { boardId: board.id, listIds: { [board.id]: first.id } },
    ...settings,
  });
  const shop = await context.newPage();
  await shop.goto(LAMP);
  return { sortpile, shop, board, first };
}

/** The only Item, as sortpile stores it. */
const storedItem = (sortpile: Page) =>
  sortpile.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open("sortpile");
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const items = await new Promise<unknown[]>((resolve, reject) => {
      const reading = db.transaction("items").objectStore("items").getAll();
      reading.onsuccess = () => resolve(reading.result);
      reading.onerror = () => reject(reading.error);
    });
    db.close();
    return items[0];
  });

/** The labels of the panel's fields, in order. */
const fields = (panel: Popup) =>
  panel.evaluate<string[]>(
    `[...document.querySelectorAll("form :is(input, select, textarea)")].map((f) => f.ariaLabel ?? f.labels[0].firstChild.textContent.trim())`,
  );

test("an unedited page is saved with a click and Enter, and the panel shows no more than it needs", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, first } = await open(context, worker);
  await clickIcon(shop, worker);
  const panel = await Popup.opened(context);
  await expect.poll(() => panel.focused()).toBe("Save");
  expect(await fields(panel)).toEqual(["Title", "Board", "List"]);
  expect(await panel.evaluate(`document.body.innerText`)).toContain("39.99");
  await panel.press("Enter");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(cards(sortpile, first.title)).toHaveText([/Desk lamp/]);
  await expect.poll(() => panel.isOpen()).toBe(false);
});

test("all that is changed in the panel shows in sortpile", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board } = await open(context, worker, {
    shownFields: ["note", "userTags", "type", "price"],
  });
  await clickIcon(shop, worker);
  const panel = await Popup.opened(context);
  await expect.poll(() => panel.focused()).toBe("Save");
  await panel.fill("Title", "My lamp");
  await panel.click("Next image");
  await panel.fill("Note", "By the window");
  await panel.fill("Type", "other");
  await panel.fill("Price", "20,50");
  await panel.fill("Add a tag", "office");
  await panel.fill("List", "new list");
  await expect.poll(() => panel.focused()).toBe("New List's title");
  await panel.type("Furniture");
  await panel.press("Enter");
  await expect.poll(() => badge(worker)).toBe("✓");
  const card = cards(sortpile, "Furniture");
  await expect(card).toContainText("My lamp");
  await expect(card).toContainText("By the window");
  await expect(card).toContainText("20.50");
  // The rest as sortpile's own copy has it.
  expect(await storedItem(sortpile)).toMatchObject({
    type: "other",
    userTags: ["office"],
    manualPreview: {
      title: "My lamp",
      imageUrl: "https://shop.example/side.png",
    },
    manualPrice: { amount: 2050, currency: "EUR" },
  });
  expect(board.lists).toHaveLength(1);
});

test("a page that is on the Board already can be moved, or only updated", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, first } = await open(context, worker, {
    shownFields: ["price"],
  });
  await clickIcon(shop, worker);
  let panel = await Popup.opened(context);
  await expect.poll(() => panel.focused()).toBe("Save");
  await panel.press("Enter");
  await expect(cards(sortpile, first.title)).toHaveCount(1);
  await expect.poll(() => badge(worker)).toBe("");
  await expect.poll(() => panel.isOpen()).toBe(false);

  await clickIcon(shop, worker);
  panel = await Popup.opened(context);
  await expect
    .poll(() => panel.buttons())
    .toEqual(["‹", "›", "Update", "Settings…"]);
  expect(await panel.evaluate(`document.body.innerText`)).toContain(
    `Already in ${first.title}.`,
  );
  await panel.fill("Title", "My lamp");
  await panel.fill("List", "new list");
  await panel.fill("New List's title", "Later");
  expect(await panel.buttons()).toEqual([
    "‹",
    "›",
    "Move it here",
    "Update only",
    "Settings…",
  ]);
  // A wrong Price isn't dropped in silence.
  await panel.fill("Price", "39.999");
  await panel.click("Update only");
  expect(await panel.evaluate(`document.activeElement.value`)).toBe("39.999");
  await panel.fill("Price", "39.99");
  await panel.click("Update only");
  await expect.poll(() => badge(worker)).toBe("=");
  await expect(cards(sortpile, first.title)).toHaveText([/My lamp/]);
  await expect.poll(() => badge(worker)).toBe("");
  await expect.poll(() => panel.isOpen()).toBe(false);

  await clickIcon(shop, worker);
  panel = await Popup.opened(context);
  await expect.poll(() => panel.buttons()).toContain("Update");
  await panel.fill("List", "new list");
  await panel.fill("New List's title", "Later");
  await panel.click("Move it here");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(cards(sortpile, "Later")).toHaveText([/My lamp/]);
  await expect(cards(sortpile, first.title)).toHaveCount(0);
  await expect.poll(() => badge(worker)).toBe("");
  await expect.poll(() => panel.isOpen()).toBe(false);

  // Enter leaves a Card that was sorted where it is, though another List is the default.
  await clickIcon(shop, worker);
  panel = await Popup.opened(context);
  await expect.poll(() => panel.buttons()).toContain("Update");
  await expect.poll(() => panel.focused()).toBe("Update");
  await panel.press("Enter");
  await expect.poll(() => badge(worker)).toBe("=");
  await expect(cards(sortpile, "Later")).toHaveCount(1);
  await expect(cards(sortpile, first.title)).toHaveCount(0);
});

test("a missing Board is asked for, and the settings choose the fields", async ({
  context,
  worker,
}) => {
  const { shop } = await open(context, worker, { defaults: { listIds: {} } });
  const settings = await context.newPage();
  await settings.goto(new URL("/settings.html", worker.url()).href);
  await settings.getByLabel("User tags").check();
  await settings.getByLabel("Note").check();
  await clickIcon(shop, worker);
  const panel = await Popup.opened(context);
  await expect
    .poll(() => panel.evaluate(`document.activeElement?.tagName`))
    .toBe("SELECT");
  expect(await fields(panel)).toEqual(["Title", "Note", "Add a tag", "Board"]);
  // My pile has no Card for the note.
  await panel.fill("Board", "my-pile");
  await expect
    .poll(() => fields(panel))
    .toEqual(["Title", "Add a tag", "Board"]);
  await panel.evaluate(`window.close()`);

  await settings.getByLabel("Show the Card before saving").uncheck();
  await settings.getByLabel("Save pages to").selectOption("My pile");
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toBe("");
});

test("Save with options opens the panel with the setting off, and only then", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, first } = await open(context, worker, {
    showCard: false,
  });
  const popup = () => worker.evaluate(() => chrome.action.getPopup({}));
  await expect.poll(popup).toBe("");
  // sortpile's own page, as a simulated click gives no access to another.
  await sortpile.bringToFront();
  // A click in the browser's own menu can't be made from here.
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true });
    (
      chrome.contextMenus.onClicked as unknown as {
        dispatch(info: object, tab: object): void;
      }
    ).dispatch({ menuItemId: "save-with-options" }, tab!);
  });
  const panel = await Popup.opened(context);
  await expect
    .poll(() => panel.evaluate(`document.querySelector("form") !== null`))
    .toBe(true);
  await expect.poll(popup).toBe("");
  await panel.evaluate(`window.close()`);
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(cards(sortpile, first.title)).toHaveCount(1);
});
