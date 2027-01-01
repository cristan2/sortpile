import {
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import { NO_BOARD } from "../src/destination.ts";
import type { BoardsCopy, Defaults } from "../src/store/store.ts";
import { badge, clickIcon, LAMP, SORTPILE, test } from "./browser.ts";
import { Popup } from "./popup.ts";

const list = (page: Page, title: string) =>
  page
    .getByRole("region", { name: title, exact: true })
    .locator(".card .title");

/** Turns the save panel off, opens sortpile and the shop, and gives what the extension copied of the first one. */
async function open(context: BrowserContext, worker: Worker) {
  await worker.evaluate(() => chrome.storage.local.set({ showCard: false }));
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  const copy = async () =>
    (await worker.evaluate(() => chrome.storage.local.get("boardsCopy")))[
      "boardsCopy"
    ] as BoardsCopy;
  await expect.poll(async () => (await copy())?.boards.length).toBe(1);
  const board = (await copy()).boards[0]!;
  const shop = await context.newPage();
  await shop.goto(LAMP);
  return { sortpile, shop, board, first: board.lists[0]! };
}

/** Locks the only Board, in the picker that its name opens. */
async function lockBoard(sortpile: Page) {
  await sortpile.getByRole("heading", { level: 1 }).getByRole("button").click();
  await sortpile.getByRole("button", { name: /^Lock board: / }).click();
}

/** Sets the defaults, and waits until the icon follows them. */
async function setDefaults(worker: Worker, defaults: Defaults, asks: boolean) {
  await worker.evaluate(
    (defaults) => chrome.storage.local.set({ defaults }),
    defaults,
  );
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toMatch(asks ? /menu\.html$/ : /^$/);
}

test("with a default Board and List, a click saves there without a question", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await setDefaults(
    worker,
    { boardId: board.id, listIds: { [board.id]: first.id } },
    false,
  );
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(list(sortpile, first.title)).toHaveText(["Desk lamp"]);
  // The same page again is on the Board already.
  await expect.poll(() => badge(worker)).toBe("");
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("=");
  await expect(list(sortpile, first.title)).toHaveCount(1);
});

test("a default List that is gone sends the page to My pile, and sortpile says so", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await setDefaults(
    worker,
    { boardId: board.id, listIds: { [board.id]: "gone" } },
    true,
  );
  // As when the List was deleted since the names were copied.
  await worker.evaluate(async (first) => {
    const { boardsCopy } = await chrome.storage.local.get<{
      boardsCopy: BoardsCopy;
    }>("boardsCopy");
    const [board] = boardsCopy.boards;
    await chrome.storage.local.set({
      boardsCopy: {
        ...boardsCopy,
        boards: [
          { ...board!, lists: [...board!.lists, { ...first, id: "gone" }] },
        ],
      },
    });
  }, first);
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toBe("");
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(
    sortpile.getByText("Desk lamp is in My pile but got no Card"),
  ).toBeVisible();
  // The names were read again, so the next click asks.
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toMatch(/menu\.html$/);
});

test("the menu asks for the Board alone when it has a default List", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await setDefaults(worker, { listIds: { [board.id]: first.id } }, true);
  await clickIcon(shop, worker);
  const menu = await Popup.opened(context);
  await expect.poll(() => menu.focused()).toBe(board.name);
  expect(await menu.buttons()).toEqual([board.name, NO_BOARD, "Settings…"]);
  await menu.press("Enter");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(list(sortpile, first.title)).toHaveText(["Desk lamp"]);
  await expect.poll(() => menu.isOpen()).toBe(false);
});

test("the menu opens on the last pick", async ({ context, worker }) => {
  const { shop, board } = await open(context, worker);
  await setDefaults(worker, { listIds: {} }, true);
  await clickIcon(shop, worker);
  let menu = await Popup.opened(context);
  await expect.poll(() => menu.focused()).toBe(board.name);
  await menu.click(NO_BOARD);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect.poll(() => menu.isOpen()).toBe(false);

  await shop.goto("https://shop.example/chair");
  await clickIcon(shop, worker);
  menu = await Popup.opened(context);
  await expect.poll(() => menu.focused()).toBe(NO_BOARD);
});

test("with a default Board, the menu asks for the List alone, which can be a new one", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await setDefaults(worker, { boardId: board.id, listIds: {} }, true);
  await clickIcon(shop, worker);
  const menu = await Popup.opened(context);
  await expect.poll(() => menu.heading()).toBe(`Save to ${board.name}`);
  await expect.poll(() => menu.focused()).toBe(first.title);
  await menu.press("ArrowDown");
  expect(await menu.focused()).toBe("New List…");
  await menu.press("Enter");
  await expect.poll(() => menu.focused()).toBe("New List's title");
  await menu.type("Furniture");
  await menu.press("Enter");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expect(list(sortpile, "Furniture")).toHaveText(["Desk lamp"]);
});

test("a locked Board can't be picked, and the settings are kept", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  const settings = await context.newPage();
  await settings.goto(new URL("/settings.html", worker.url()).href);
  const defaultBoard = settings.getByRole("combobox", {
    name: "Board",
    exact: true,
  });
  const defaultList = settings.getByRole("combobox", {
    name: board.name,
    exact: true,
  });
  await defaultBoard.selectOption(board.name);
  await defaultList.selectOption(first.title);
  await settings.reload();
  await expect(defaultBoard).toHaveValue(board.id);
  await expect(defaultList).toHaveValue(first.id);
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toBe("");

  // Its Board counts as missing once it is locked, which the extension learns as the user leaves sortpile. The
  // event is simulated, as Playwright keeps every page focused.
  await sortpile.bringToFront();
  await lockBoard(sortpile);
  await shop.bringToFront();
  await expect
    .poll(async () => {
      await sortpile.evaluate(() => window.dispatchEvent(new Event("blur")));
      return worker.evaluate(() => chrome.action.getPopup({}));
    })
    .toMatch(/menu\.html$/);
  await clickIcon(shop, worker);
  const menu = await Popup.opened(context);
  await expect.poll(() => menu.focused()).toBe(NO_BOARD);
  expect(await menu.buttons()).toEqual([NO_BOARD, "Settings…"]);
  expect(
    await menu.evaluate(
      `document.querySelector("button:disabled").textContent.trim()`,
    ),
  ).toBe(`${board.name} (locked)`);
});

test("the menu drops a Board that was locked since the names were copied, and saves only once", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await setDefaults(worker, { boardId: board.id, listIds: {} }, true);
  await lockBoard(sortpile);
  await clickIcon(shop, worker);
  const menu = await Popup.opened(context);
  await expect.poll(() => menu.heading()).toBe("Save to…");
  await expect.poll(() => menu.focused()).toBe(NO_BOARD);
  await menu.evaluate(
    `document.activeElement.click(); document.activeElement.click()`,
  );
  await expect.poll(() => badge(worker)).toBe("✓");
  // A second save would show "=".
  await expect.poll(() => badge(worker)).toBe("");
  await expect(list(sortpile, first.title)).toHaveCount(0);
});
