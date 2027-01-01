import {
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import { MY_PILE_ID } from "@sortpile/core";
import type { BoardsCopy } from "../src/store/store.ts";
import {
  badge,
  clickIcon,
  LAMP,
  SORTPILE,
  test,
  withoutMenu,
} from "./browser.ts";
import { Popup } from "./popup.ts";

/** The Pile a saved page goes to (SPEC §19.3.4), with the Own piles "Articles" and "Games" in sortpile. */

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const header = (page: Page, name: string) =>
  pile(page, name).locator("button.header");

async function makePile(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("button", { name: "+ New pile" }).click();
  const field = page.getByRole("textbox", { name: "New pile name" });
  await field.fill(name);
  await field.press("Enter");
  await expect(header(page, name)).toHaveAttribute("aria-expanded", "true");
}

/** Opens a Pile, if it isn't, and picks a command of its menu. */
async function choose(page: Page, name: string, item: string): Promise<void> {
  await openPile(page, name);
  await panel(page)
    .getByRole("button", { name: `Pile menu: ${name}` })
    .click();
  await panel(page).getByRole("button", { name: item, exact: true }).click();
}

async function openPile(page: Page, name: string): Promise<void> {
  if ((await header(page, name).getAttribute("aria-expanded")) === "false")
    await header(page, name).click();
}

/** Expects the saved lamp in that Pile alone. */
async function expectLampIn(sortpile: Page, name: string): Promise<void> {
  const showPlaced = sortpile.getByRole("checkbox", { name: "Show placed" });
  await openPile(sortpile, name);
  await showPlaced.check();
  await expect(pile(sortpile, name).locator("li.item .title")).toHaveText([
    "Desk lamp",
  ]);
}

const copyOf = async (worker: Worker) =>
  (await worker.evaluate(() => chrome.storage.local.get("boardsCopy")))[
    "boardsCopy"
  ] as BoardsCopy | undefined;

/** Opens sortpile with its two Piles, "Articles" the main default and "Games" the first Board's, and the shop. */
async function open(context: BrowserContext, worker: Worker) {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  await makePile(sortpile, "Articles");
  await makePile(sortpile, "Games");
  await choose(sortpile, "Articles", "Make default");
  await choose(sortpile, "Games", "Use for this board");
  const shop = await context.newPage();
  await shop.goto(LAMP);
  // This browser doesn't say by itself that the user turned from sortpile.
  await sortpile.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect
    .poll(async () => (await copyOf(worker))?.boards[0]?.defaultPileId)
    .toBeDefined();
  const board = (await copyOf(worker))!.boards[0]!;
  return { sortpile, shop, board, first: board.lists[0]! };
}

const line = (panel: Popup) =>
  panel.evaluate<string>(
    `document.querySelector(".destination").innerText.split("\\n")[0]`,
  );
const pickedPile = (panel: Popup) =>
  panel.evaluate<string>(
    `[...document.querySelectorAll("label")].find((l) => l.firstChild.textContent.trim() === "Pile").control.selectedOptions[0].text`,
  );

test("a page goes to its Board's own default Pile", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await worker.evaluate((stored) => chrome.storage.local.set(stored), {
    defaults: { boardId: board.id, listIds: { [board.id]: first.id } },
  });
  await clickIcon(shop, worker);
  const save = await Popup.opened(context);
  await expect
    .poll(() => line(save))
    .toContain(`Games · ${board.name} › ${first.title}`);
  await save.click("Save");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expectLampIn(sortpile, "Games");

  // Once it is on the Board it stays in its Pile, so none is named or offered.
  await clickIcon(shop, worker);
  const again = await Popup.opened(context);
  await expect
    .poll(() => line(again))
    .toMatch(new RegExp(`^${board.name} › ${first.title}`));
  await again.click("Change");
  await expect
    .poll(() =>
      again.evaluate<string[]>(
        `[...document.querySelectorAll("label")].map((l) => l.firstChild.textContent.trim())`,
      ),
    )
    .toEqual(["Board", "List"]);
});

test("a page for no Board goes to the main default, with no question", async ({
  context,
  worker,
}) => {
  const { sortpile, shop } = await open(context, worker);
  await withoutMenu(worker);
  await clickIcon(shop, worker);
  await expect.poll(() => badge(worker)).toBe("✓");
  await expectLampIn(sortpile, "Articles");
});

test("Change follows the Board until a Pile is picked, for that save alone", async ({
  context,
  worker,
}) => {
  const { sortpile, shop, board, first } = await open(context, worker);
  await worker.evaluate((stored) => chrome.storage.local.set(stored), {
    defaults: { boardId: board.id, listIds: { [board.id]: first.id } },
  });
  await clickIcon(shop, worker);
  const save = await Popup.opened(context);
  await expect.poll(() => line(save)).toContain("Games · ");
  await save.click("Change");
  await expect.poll(() => pickedPile(save)).toBe("Games");
  await save.fill("Board", MY_PILE_ID);
  await expect.poll(() => pickedPile(save)).toBe("Articles");
  await save.fill("Pile", MY_PILE_ID);
  await save.fill("Board", board.id);
  await expect.poll(() => pickedPile(save)).toBe("My pile");
  await save.click("Save");
  await expect.poll(() => badge(worker)).toBe("✓");
  await expectLampIn(sortpile, "My pile");

  const chair = await context.newPage();
  await chair.goto("https://shop.example/chair");
  await clickIcon(chair, worker);
  const next = await Popup.opened(context);
  await expect.poll(() => line(next)).toContain("Games · ");
});

/** Makes "Games" the main default in what sortpile stored. Runs in the page. */
async function makeGamesTheDefault(): Promise<void> {
  const done = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const db = await done(indexedDB.open("sortpile"));
  const tx = db.transaction(["meta", "piles"], "readwrite");
  const piles = (await done(tx.objectStore("piles").getAll())) as {
    id: string;
    name: string;
  }[];
  const meta = tx.objectStore("meta");
  const settings = (await done(meta.get("settings"))) as object;
  const defaultPileId = piles.find(({ name }) => name === "Games")!.id;
  await done(meta.put({ ...settings, defaultPileId }, "settings"));
  db.close();
}

test("a page that waited goes to the default as it is when sortpile opens", async ({
  context,
  worker,
}) => {
  const { sortpile, shop } = await open(context, worker);
  // Through the panel, which names the default of now but must not send it.
  await worker.evaluate(
    (boardId) =>
      chrome.storage.local.set({ defaults: { boardId, listIds: {} } }),
    MY_PILE_ID,
  );
  // A page at sortpile's address that isn't the app: it takes no pages, but can change what sortpile stored.
  const other = new URL("/other", SORTPILE).href;
  await context.route(other, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Other</h1>" }),
  );
  await sortpile.goto(other);
  await clickIcon(shop, worker);
  const save = await Popup.opened(context);
  await expect.poll(() => line(save)).toContain("Articles · No Board");
  await save.click("Save");
  await expect.poll(() => badge(worker), { timeout: 8_000 }).toBe("1");
  await sortpile.evaluate(makeGamesTheDefault);
  await sortpile.goto(SORTPILE);
  await expect.poll(() => badge(worker)).toBe("");
  await expectLampIn(sortpile, "Games");
});
