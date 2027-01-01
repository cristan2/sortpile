import {
  ENTRY_POINT_VERSION,
  MY_PILE_ID,
  type EntryPointAnswer,
  type EntryPointAnswers,
  type EntryPointQuestion,
  type HandedPage,
  type Id,
} from "@sortpile/core";
import {
  expect,
  test as base,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { STARTER_LIST_TITLE } from "../src/names.ts";
import { FakeDropbox } from "./dropbox.ts";
import { BUILT_PORT } from "./ports.ts";
import { toggleLock } from "./start.ts";

/** The entry point for pages (SPEC §18), used by a script in the page as another program would. */

const ORIGIN = `http://127.0.0.1:${BUILT_PORT}`;

/** Asks nothing of our server, which would ask the shops. */
const withoutServer = (context: BrowserContext) =>
  context.route("**/api/**", (route) =>
    route.fulfill({ status: 503, json: { error: "unavailable" } }),
  );

const test = base.extend<{ context: BrowserContext }>({
  baseURL: ORIGIN,
  context: async ({ browser }, use) => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    await withoutServer(context);
    await use(context);
    await context.close();
  },
});

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const titles = (page: Page, title: string) =>
  list(page, title).locator(".card .title");
const menuButton = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });

const handed = (
  name: string,
  fields: Partial<HandedPage> = {},
): HandedPage => ({
  id: `id-${name}`,
  targetUrl: `https://shop.example/${name}`,
  pile: MY_PILE_ID,
  preview: { title: name, site: "Shop", fetchedAt: 1 },
  ...fields,
});

/** Asks the open app, once it answers `hello`. The question itself is sent only once, as it may change data. */
async function ask<K extends EntryPointQuestion["kind"]>(
  page: Page,
  question: EntryPointQuestion & { readonly kind: K },
): Promise<EntryPointAnswers[K]> {
  const message = await page.evaluate(
    async ({ question, version }) => {
      const send = (question: object) =>
        new Promise<EntryPointAnswer>((resolve) => {
          const id = crypto.randomUUID();
          window.addEventListener("message", ({ data }) => {
            const answer = data as EntryPointAnswer;
            if (answer.sortpile === "answer" && answer.id === id)
              resolve(answer);
          });
          window.postMessage(
            { sortpile: "request", version, id, question },
            location.origin,
          );
        });
      await new Promise<void>((resolve) => {
        const hello = () =>
          void send({ kind: "hello" }).then(() => {
            clearInterval(asking);
            resolve();
          });
        const asking = setInterval(hello, 100);
        hello();
      });
      return send(question);
    },
    { question, version: ENTRY_POINT_VERSION },
  );
  if (!message.ok) throw new Error(message.reason);
  return message.answer as EntryPointAnswers[K];
}

const add = async (page: Page, ...pages: HandedPage[]) =>
  (await ask(page, { kind: "addPages", pages })).pages;

async function firstBoard(page: Page) {
  const { boards } = await ask(page, { kind: "boards" });
  const board = boards[0]!;
  return { boardId: board.id, listId: board.lists[0]!.id };
}

test("pages show at once where they were sent, and after a reload", async ({
  page,
}) => {
  await page.goto("/");
  const { boardId, listId } = await firstBoard(page);
  const toList = handed("Lamp", {
    destination: { listId },
    note: "For the desk",
  });
  expect(await add(page, toList)).toMatchObject([
    { stored: true, listTitle: STARTER_LIST_TITLE, outcome: { kind: "list" } },
  ]);
  await expect(titles(page, STARTER_LIST_TITLE)).toHaveText(["Lamp"]);
  await add(
    page,
    handed("Desk", { destination: { boardId, newListTitle: "Furniture" } }),
    handed("Chair"),
  );
  await expect(titles(page, "Furniture")).toHaveText(["Desk"]);
  const row = page.locator("li.item", { hasText: "Chair" });
  await expect(row).toBeVisible();
  // The same page again adds nothing.
  expect(await add(page, toList)).toMatchObject([
    { stored: true, outcome: { kind: "repeated" } },
  ]);

  await page.reload();
  await expect(titles(page, STARTER_LIST_TITLE)).toHaveText(["Lamp"]);
  await expect(titles(page, "Furniture")).toHaveText(["Desk"]);
  await expect(row).toBeVisible();
  await expect(page.locator(".card")).toHaveCount(2);
});

test("a page already on the Board can be moved, and a locked Board takes none", async ({
  page,
}) => {
  await page.goto("/");
  const { boardId, listId } = await firstBoard(page);
  await add(page, handed("Lamp", { destination: { listId } }));
  const destination = { boardId, newListTitle: "Later" };
  const [again] = await add(
    page,
    handed("other", {
      targetUrl: "https://shop.example/Lamp?utm_source=mail",
      destination,
    }),
  );
  expect(again).toMatchObject({
    listTitle: STARTER_LIST_TITLE,
    outcome: { kind: "already-placed", listId },
  });
  await expect(page.locator(".card")).toHaveCount(1);
  const { cardId } = (again as { outcome: { cardId: Id } }).outcome;
  expect(await ask(page, { kind: "moveCard", cardId, destination })).toEqual({
    moved: true,
  });
  await expect(titles(page, "Later")).toHaveText(["Lamp"]);

  await toggleLock(page);
  // Nobody reads the answer to a page that waited, so the app says it.
  await ask(page, {
    kind: "addPages",
    waited: true,
    pages: [handed("Desk", { destination: { listId } })],
  });
  await expect(
    page.getByText(
      "Desk is in My pile but got no Card, because its Board is locked.",
    ),
  ).toBeVisible();
  await expect(page.locator(".card")).toHaveCount(1);
  await expect(page.locator("li.item", { hasText: "Desk" })).toBeVisible();
});

test("a page isn't added to data that a synced copy has replaced", async ({
  page,
}) => {
  await page.goto("/");
  await ask(page, { kind: "boards" });
  // As another tab leaves the data when it takes the synced copy, before this one has heard of it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("sortpile");
        opening.onerror = () => reject(opening.error!);
        opening.onsuccess = () => {
          const database = opening.result;
          const change = database.transaction("meta", "readwrite");
          change.objectStore("meta").put(1, "replacements");
          change.oncomplete = () => {
            database.close();
            resolve();
          };
        };
      }),
  );
  expect(await add(page, handed("Lamp"))).toEqual([
    { stored: false, reason: "not-stored" },
  ]);
  const row = page.locator("li.item", { hasText: "Lamp" });
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Once this tab has loaded the copy, it takes the page.
  await expect
    .poll(async () => (await add(page, handed("Lamp")))[0]!.stored)
    .toBe(true);
  await expect(row).toBeVisible();
});

test("a page that arrives as the app opens waits for the synced copy, and causes no conflict", async ({
  browser,
}) => {
  const dropbox = new FakeDropbox();
  const open = async () => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    await withoutServer(context);
    await dropbox.answer(context);
    const page = await context.newPage();
    await page.goto("/");
    await menuButton(page).click();
    await page.getByRole("button", { name: "Sync with Dropbox…" }).click();
    await expect(async () => {
      expect(
        await page.evaluate(() => localStorage.getItem("sortpile.dropbox")),
      ).toContain("secret-refresh");
      expect(dropbox.file).toBeDefined();
    }).toPass({ timeout: 10_000 });
    return page;
  };
  const one = await open();
  const two = await open();
  const { listId } = await firstBoard(one);
  await expect.poll(async () => (await firstBoard(two)).listId).toBe(listId);

  await two.goto("about:blank");
  await add(one, handed("Lamp", { destination: { listId } }));
  await expect(titles(one, STARTER_LIST_TITLE)).toHaveText(["Lamp"]);
  // Leaving the tab uploads what waits.
  await one.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => dropbox.file!.text).toContain("Lamp");

  await two.goto("/");
  expect(
    await add(two, handed("Desk", { destination: { listId } })),
  ).toMatchObject([{ stored: true }]);
  await expect(titles(two, STARTER_LIST_TITLE)).toHaveText(["Lamp", "Desk"]);
  await expect(two.getByRole("dialog")).toHaveCount(0);

  // The same with a copy that waits for the user to leave a text field.
  await add(two, handed("Chair", { destination: { listId } }));
  await two.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => dropbox.file!.text).toContain("Chair");
  await one.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      const field = document.createElement("input");
      field.id = "busy";
      document.body.append(field);
      field.focus();
    }),
  );
  await one.goto("/");
  const adding = add(one, handed("Shelf", { destination: { listId } }));
  await one.waitForTimeout(1_500);
  await expect(titles(one, STARTER_LIST_TITLE)).toHaveText(["Lamp"]);
  await one.locator("#busy").blur();
  expect(await adding).toMatchObject([{ stored: true }]);
  await expect(titles(one, STARTER_LIST_TITLE)).toHaveText([
    "Lamp",
    "Desk",
    "Chair",
    "Shelf",
  ]);
  await expect(one.getByRole("dialog")).toHaveCount(0);
  await one.context().close();
  await two.context().close();
});
