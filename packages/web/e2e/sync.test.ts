import { readFile } from "node:fs/promises";
import {
  expect,
  test as base,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { STARTER_LIST_TITLE } from "../src/names.ts";
import { SYNC_NAME } from "../src/sync/browser.ts";
import { FakeDropbox } from "./dropbox.ts";
import { BUILT_PORT } from "./ports.ts";

/** Sync through a made-up Dropbox (SPEC §17), on the real server, so that what reaches it can be seen. */

const ORIGIN = `http://127.0.0.1:${BUILT_PORT}`;

const test = base.extend<{
  dropbox: FakeDropbox;
  /** Opens the app in a browser of its own, with no data yet. */
  openBrowser: () => Promise<Page>;
}>({
  baseURL: ORIGIN,
  // Playwright wants the first argument destructured.
  // eslint-disable-next-line no-empty-pattern
  dropbox: async ({}, use) => use(new FakeDropbox()),
  openBrowser: async ({ browser, dropbox }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL: ORIGIN });
      contexts.push(context);
      await dropbox.answer(context);
      const page = await context.newPage();
      await page.goto("/");
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

const menuButton = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });
const titles = (page: Page) => page.locator(".card .title");
const group = (page: Page) =>
  page.getByRole("group", { name: "Sync with Dropbox" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Which copy do you want to keep?" });

async function add(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", {
    name: `Add card to ${STARTER_LIST_TITLE}`,
  });
  await box.fill(text);
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await box.blur();
}

async function choose(page: Page, command: string): Promise<void> {
  await menuButton(page).click();
  await page.getByRole("button", { name: command }).click();
}

/** Turns Sync on, and waits until the browser is back from Dropbox. */
async function link(page: Page): Promise<void> {
  await choose(page, "Sync with Dropbox…");
  // Not `poll`: reading the page throws while it leaves or comes back, and only `toPass` tries again.
  await expect(async () => {
    expect(
      await page.evaluate(() => localStorage.getItem("sortpile.dropbox")),
    ).toContain("secret-refresh");
  }).toPass({ timeout: 10_000 });
  await expect(page).toHaveURL(`${ORIGIN}/`);
}

/** Leaves the tab, which uploads what waits, and returns to it a minute later, which checks. */
async function leaveAndReturn(page: Page): Promise<void> {
  await show(page, "hidden");
  await page.clock.setFixedTime(
    (await page.evaluate(() => Date.now())) + 60_000,
  );
  await show(page, "visible");
}

const show = (page: Page, state: DocumentVisibilityState) =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => value,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

const syncedTitles = (dropbox: FakeDropbox) => {
  const { data } = JSON.parse(
    dropbox.file?.text ?? '{"data":{"items":{}}}',
  ) as { data: { items: Record<string, { text?: string }> } };
  return Object.values(data.items)
    .map((item) => item.text)
    .sort();
};

test("a Card added in one browser shows in the other, and our server sees none of it", async ({
  dropbox,
  openBrowser,
}) => {
  const one = await openBrowser();
  const two = await openBrowser();
  const seen: string[] = [];
  for (const page of [one, two])
    page.context().on("request", (request) => {
      if (new URL(request.url()).origin === ORIGIN)
        seen.push(
          `${request.url()} ${JSON.stringify(request.headers())} ${request.postData()}`,
        );
    });

  await add(one, "Hades");
  await link(one);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  await menuButton(one).click();
  await expect(group(one)).toContainText("Last synced at");
  await one.keyboard.press("Escape");

  // A browser with nothing in it takes the synced copy without asking.
  await link(two);
  await expect(titles(two)).toHaveText(["Hades"]);

  await add(one, "Celeste");
  await show(one, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Celeste", "Hades"]);
  // By coming back to the tab, then by opening the app.
  await leaveAndReturn(two);
  await expect(titles(two)).toHaveCount(2);
  await add(two, "Gris");
  await show(two, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toHaveLength(3);
  await one.reload();
  await expect(titles(one)).toHaveCount(3);

  expect(seen.length).toBeGreaterThan(0);
  // The one-time codes reach it in the address of the return, and are worth nothing by themselves.
  const secrets = dropbox.secrets.filter((s) => !s.startsWith("secret-code"));
  for (const text of [...secrets, "Hades", "Celeste", "Gris"])
    expect(seen.filter((request) => request.includes(text))).toEqual([]);
  // Nor is the token anywhere in the synced copy.
  for (const secret of dropbox.secrets)
    expect(dropbox.file!.text).not.toContain(secret);
});

const syncNow = (page: Page) =>
  group(page).getByRole("button", { name: "Sync now" });

/** Two browsers linked to one Dropbox, both holding "Hades". */
async function bothLinked(
  dropbox: FakeDropbox,
  openBrowser: () => Promise<Page>,
) {
  const one = await openBrowser();
  await add(one, "Hades");
  await link(one);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  const two = await openBrowser();
  await link(two);
  await expect(titles(two)).toHaveText(["Hades"]);
  return { one, two };
}

test("Sync now uploads in one browser and downloads in the other, with no wait, from the keyboard on a phone too", async ({
  dropbox,
  openBrowser,
}) => {
  const { one, two } = await bothLinked(dropbox, openBrowser);
  // No timer of its own runs out from here on, so that only the button can sync.
  for (const page of [one, two])
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  await add(one, "Celeste");
  await menuButton(one).click();
  await expect(group(one)).toContainText("Changes are waiting to sync.");
  await syncNow(one).click();
  await expect(group(one)).toContainText("Up to date. Last synced at");
  expect(syncedTitles(dropbox)).toEqual(["Celeste", "Hades"]);

  await two.setViewportSize({ width: 375, height: 667 });
  await menuButton(two).click();
  await expect(syncNow(two)).toBeInViewport({ ratio: 1 });
  expect(
    await two.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  const reach = async () => {
    await two.keyboard.press("Tab");
    await expect(syncNow(two)).toBeFocused({ timeout: 100 });
  };
  await expect(reach).toPass({ intervals: [0] });
  await two.keyboard.press("Enter");
  await expect(titles(two)).toHaveCount(2);
  await expect(group(two)).toContainText("Up to date.");
  await expect(syncNow(two)).toBeFocused();

  // The answer belongs to the open menu: later it would no longer be true.
  await two.keyboard.press("Escape");
  await menuButton(two).click();
  await expect(group(two)).toContainText("Last synced at");
  await expect(group(two)).not.toContainText("Up to date");
});

test("Sync now says that it runs, runs once at a time, and says why it failed", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  await add(page, "Hades");
  await link(page);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  await add(page, "Celeste");
  await menuButton(page).click();

  let answer = () => {};
  dropbox.beforeUpload = () =>
    new Promise<void>((resolve) => (answer = resolve));
  const { length } = dropbox.calls;
  await syncNow(page).click();
  await expect(group(page)).toContainText("Syncing…");
  await syncNow(page).click();
  await expect.poll(() => dropbox.calls.slice(length)).toHaveLength(2);
  answer();
  await expect(group(page)).toContainText("Up to date.");
  // A second check would be waiting for the lock, so it is over once this has had it.
  await page.evaluate(async (name) => {
    await navigator.locks.request(name, () => {});
  }, SYNC_NAME);
  expect(dropbox.calls.slice(length)).toEqual([
    "/2/files/get_metadata",
    "/2/files/upload",
  ]);

  // Not `setOffline`: the made-up Dropbox would still answer.
  await page.context().route(/dropboxapi\.com/, (route) => route.abort());
  await syncNow(page).click();
  await expect(group(page)).toContainText(
    "The last sync failed (Dropbox could not be reached). Last synced at",
  );
  await expect(syncNow(page)).toBeFocused();
});

test("Sync now that finds a conflict closes the menu and asks, and isn't offered until the choice is made", async ({
  dropbox,
  openBrowser,
}) => {
  const { one, two } = await bothLinked(dropbox, openBrowser);
  await add(one, "Celeste");
  await show(one, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toHaveLength(2);
  await add(two, "Gris");
  await menuButton(two).click();
  await syncNow(two).click();
  await expect(dialog(two)).toBeVisible();
  await expect(group(two)).toBeHidden();
  await dialog(two).getByRole("button", { name: "Decide later" }).click();
  await expect(menuButton(two)).toBeFocused();

  await menuButton(two).click();
  await expect(
    group(two).getByRole("button", { name: "Choose which copy to keep…" }),
  ).toBeVisible();
  await expect(syncNow(two)).toBeHidden();
  await two.keyboard.press("Escape");

  // A failed sync hides the choice put off: asking for a sync brings it back.
  const fail = (route: Route) => route.abort();
  await two.context().route(/dropboxapi\.com/, fail);
  await leaveAndReturn(two);
  await menuButton(two).click();
  await expect(group(two)).toContainText("The last sync failed");
  await two.context().unroute(/dropboxapi\.com/, fail);
  await syncNow(two).click();
  await expect(dialog(two)).toBeVisible();
});

test("a conflict that Sync now finds waits while the user types elsewhere", async ({
  dropbox,
  openBrowser,
}) => {
  const { one, two } = await bothLinked(dropbox, openBrowser);
  await add(one, "Celeste");
  await show(one, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toHaveLength(2);
  await add(two, "Gris");

  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await two.context().route(/files\/download/, async (route) => {
    await held;
    await route.fallback();
  });
  await menuButton(two).click();
  await syncNow(two).click();
  await two.keyboard.press("/");
  const search = two.getByRole("searchbox", { name: "Search cards" });
  await expect(search).toBeFocused();
  answer();
  await expect(group(two)).toContainText("Paused until you choose");
  await expect(search).toBeFocused();
  await expect(dialog(two)).toBeHidden();
  await search.blur();
  await expect(dialog(two)).toBeVisible();
});

test("Sync now that Dropbox refuses leaves the focus in the menu", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  await link(page);
  dropbox.revokeAll();
  await menuButton(page).click();
  await syncNow(page).click();
  await expect(group(page)).toContainText("no longer lets sortpile in");
  await expect(syncNow(page)).toBeHidden();
  await expect(
    group(page).getByRole("button", { name: "Stop syncing" }),
  ).toBeFocused();
});

test("with Sync off, nothing is asked of Dropbox", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  await add(page, "Hades");
  await leaveAndReturn(page);
  await page.reload();
  await expect(titles(page)).toHaveText(["Hades"]);
  await menuButton(page).click();
  await expect(
    page.getByRole("button", { name: "Sync with Dropbox…" }),
  ).toBeVisible();
  expect(dropbox.calls).toEqual([]);
});

/** Two linked browsers that both hold "Hades", then a change in each: `two` is asked. */
async function conflict(
  dropbox: FakeDropbox,
  openBrowser: () => Promise<Page>,
) {
  const { one, two } = await bothLinked(dropbox, openBrowser);
  await add(one, "Celeste");
  await show(one, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Celeste", "Hades"]);
  await add(two, "Gris");
  await leaveAndReturn(two);
  await expect(dialog(two)).toBeVisible();
  return { one, two };
}

/** Makes a choice in the dialog, and returns the Backup of the copy not kept. */
async function keep(page: Page, choice: string): Promise<string> {
  const pending = page.waitForEvent("download");
  await dialog(page).getByRole("button", { name: choice }).click();
  const saved = await pending;
  expect(saved.suggestedFilename()).toMatch(
    /^sortpile-backup-\d{4}-\d{2}-\d{2}\.json$/,
  );
  await expect(dialog(page)).toBeHidden();
  return readFile(await saved.path(), "utf8");
}

async function restore(page: Page, text: string): Promise<void> {
  const pending = page.waitForEvent("filechooser");
  await choose(page, "Restore backup…");
  await (
    await pending
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
}

test("a conflict keeps this browser's data, and the synced copy can be restored", async ({
  dropbox,
  openBrowser,
}) => {
  const { two } = await conflict(dropbox, openBrowser);
  const saved = await keep(two, "Keep this browser’s data");
  await expect(titles(two)).toHaveText(["Hades", "Gris"]);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Gris", "Hades"]);

  await restore(two, saved);
  await expect(titles(two)).toHaveText(["Hades", "Celeste"]);
});

test("a conflict keeps the synced copy, also after Decide later, and this browser's data can be restored", async ({
  dropbox,
  openBrowser,
}) => {
  const { two } = await conflict(dropbox, openBrowser);
  // Esc puts the choice off, as the button does.
  await two.keyboard.press("Escape");
  await expect(dialog(two)).toBeHidden();
  await leaveAndReturn(two);
  await menuButton(two).click();
  await expect(group(two)).toContainText("Paused until you choose");
  await expect(dialog(two)).toBeHidden();
  await group(two)
    .getByRole("button", { name: "Choose which copy to keep…" })
    .click();
  await expect(titles(two)).toHaveText(["Hades", "Gris"]);

  const saved = await keep(two, "Keep the synced copy");
  await expect(titles(two)).toHaveText(["Hades", "Celeste"]);
  expect(syncedTitles(dropbox)).toEqual(["Celeste", "Hades"]);

  await restore(two, saved);
  await expect(titles(two)).toHaveText(["Hades", "Gris"]);
});

test("asks again when the synced copy changes while the choice is carried out", async ({
  dropbox,
  openBrowser,
}) => {
  const { two } = await conflict(dropbox, openBrowser);
  const { text } = dropbox.file!;
  dropbox.beforeUpload = async () =>
    dropbox.put(text.replace("Celeste", "Ori"));
  await dialog(two)
    .getByRole("button", { name: "Keep this browser’s data" })
    .click();
  await expect(dialog(two)).toContainText("Please choose again");
  expect(syncedTitles(dropbox)).toEqual(["Hades", "Ori"]);
  await keep(two, "Keep the synced copy");
  await expect(titles(two)).toHaveText(["Hades", "Ori"]);
});

test("a synced copy deleted, then made again from old data, isn't taken unasked", async ({
  dropbox,
  openBrowser,
}) => {
  const one = await openBrowser();
  await add(one, "Hades");
  await link(one);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  const two = await openBrowser();
  await link(two);
  await expect(titles(two)).toHaveText(["Hades"]);
  await add(one, "Celeste");
  await show(one, "hidden");
  await expect.poll(() => syncedTitles(dropbox)).toHaveLength(2);

  dropbox.file = null;
  await leaveAndReturn(two);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  await leaveAndReturn(one);
  await expect(dialog(one)).toBeVisible();
  await expect(titles(one)).toHaveText(["Hades", "Celeste"]);
});

test("Stop syncing forgets and revokes the token, in every tab, and keeps the data", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  await add(page, "Hades");
  const other = await page.context().newPage();
  await other.goto("/");
  await link(page);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  // The other tab follows without a reload.
  await menuButton(other).click();
  await expect(group(other)).toContainText("Last synced");

  await choose(page, "Stop syncing");
  await expect.poll(() => dropbox.linkedBrowsers).toBe(0);
  await expect(group(other)).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "secret-",
  );

  const { length } = dropbox.calls;
  await other.keyboard.press("Escape");
  await add(other, "Celeste");
  await leaveAndReturn(other);
  await page.reload();
  await expect(titles(page)).toHaveText(["Hades", "Celeste"]);
  expect(dropbox.calls).toHaveLength(length);
  expect(syncedTitles(dropbox)).toEqual(["Hades"]);
});

test("a refused token stops Sync, says so once, and linking again goes on", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  await add(page, "Hades");
  await link(page);
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Hades"]);
  dropbox.revokeAll();
  await leaveAndReturn(page);
  const notice = page.getByRole("alert").filter({ hasText: "Dropbox" });
  await expect(notice).toContainText("no longer lets sortpile in");

  await add(page, "Celeste");
  const { length } = dropbox.calls;
  await page.reload();
  await expect(titles(page)).toHaveText(["Hades", "Celeste"]);
  await menuButton(page).click();
  await expect(group(page)).toContainText("no longer lets sortpile in");
  await expect(notice).toBeHidden();
  expect(dropbox.calls).toHaveLength(length);

  await page.getByRole("button", { name: "Link to Dropbox again…" }).click();
  await expect.poll(() => syncedTitles(dropbox)).toEqual(["Celeste", "Hades"]);
  await expect(dialog(page)).toBeHidden();
});

test("a sign-in that is cancelled changes nothing, and one not asked for is refused", async ({
  dropbox,
  openBrowser,
}) => {
  const page = await openBrowser();
  dropbox.cancels = true;
  await choose(page, "Sync with Dropbox…");
  await expect.poll(() => dropbox.calls).toEqual(["/oauth2/authorize"]);
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(menuButton(page)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.goto("/?code=stolen&state=other");
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole("alert")).toContainText("could not be turned on");
  expect(dropbox.calls).toHaveLength(1);
});
