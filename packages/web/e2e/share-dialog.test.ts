import { readFile } from "node:fs/promises";
import {
  apply,
  emptyState,
  SHARES_PATH,
  sequentialIds,
  toBackup,
  type Context,
  type Filter,
  type Id,
  type Operation,
  type State,
} from "@sortpile/core";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { STARTER_LIST_TITLE } from "../src/names.ts";
import { SHARE_LINKS_KEY } from "../src/share/rememberedLinks.ts";
import { FakeDropbox } from "./dropbox.ts";
import { BUILT_PORT, GATED_PORT } from "./ports.ts";
import { PASSWORD } from "./sign-in.ts";
import { boardPicker } from "./start.ts";

/** Making, listing and deleting Share links in the app (SPEC §13.5), on the real server. */

const ORIGIN = `http://127.0.0.1:${BUILT_PORT}`;
const GATED = `http://127.0.0.1:${GATED_PORT}`;
const GONE = "This link has expired or was deleted.";
const PHONE = { width: 390, height: 780 };

test.use({
  baseURL: ORIGIN,
  permissions: ["clipboard-read", "clipboard-write"],
});

/**
 * The Board "Sale" with the Lists "Buy" (Hades, checked, and Tunic, with a note) and "Later" (Celeste). Only
 * Hades and Tunic have a demo. "Other" has no Cards.
 */
function saleState(options: { filter?: Filter; locked?: true } = {}): State {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("d11"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): Id => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds[0]!;
  };
  const sale = step({ kind: "createBoard", name: "Sale" });
  const buy = step({ kind: "addList", boardId: sale, title: "Buy" });
  const later = step({ kind: "addList", boardId: sale, title: "Later" });
  step({ kind: "addItemsFromLines", text: "Hades\nTunic", listId: buy });
  step({ kind: "addItemsFromLines", text: "Celeste", listId: later });
  step({ kind: "createBoard", name: "Other" });
  const { boards, cards, items } = state;
  const withDemo = Object.values(items)
    .filter(({ text }) => text !== "Celeste")
    .map((item) => [
      item.id,
      {
        ...item,
        preview: {
          title: item.text!,
          site: "",
          storeFacts: { hasDemo: true },
          fetchedAt: Date.now(),
        },
      },
    ]);
  const [hades, tunic] = state.lists[buy]!.cardIds.map((id) => cards[id]!);
  return {
    ...state,
    items: { ...items, ...Object.fromEntries(withDemo) },
    cards: {
      ...cards,
      [hades!.id]: { ...hades!, checked: true },
      [tunic!.id]: { ...tunic!, note: "with Sam" },
    },
    boards: {
      ...boards,
      [sale]: { ...boards[sale]!, filter: null, ...options },
    },
    settings: { ...state.settings, activeBoardId: sale },
  };
}

const menu = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: /^Share “/ });
const inDialog = (page: Page, name: string | RegExp) =>
  dialog(page).getByRole("button", { name });
const titles = (page: Page) => page.locator(".card .title");
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function restore(page: Page, state: State): Promise<void> {
  await menu(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "sale.json",
    mimeType: "application/json",
    buffer: Buffer.from(toBackup(state)),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(heading(page)).toContainText("Sale");
}

async function open(page: Page, state: State): Promise<void> {
  await page.goto("/");
  await restore(page, state);
}

async function share(page: Page): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Share board…" }).click();
  await expect(dialog(page)).toBeVisible();
}

/** Makes the link the open dialog describes, and closes it. */
async function make(page: Page): Promise<string> {
  await inDialog(page, "Make link").click();
  const url = await dialog(page).getByLabel("Share link").inputValue();
  await inDialog(page, "Close").click();
  return url;
}

/** What someone with no session sees, in a browser of their own. */
async function visit(browser: Browser, url: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function deleteBoard(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
}

test("makes a link that opens without a session, copies it, lists it and deletes it", async ({
  browser,
  page,
}) => {
  await page.goto(GATED);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  const box = page.getByRole("textbox", {
    name: `Add card to ${STARTER_LIST_TITLE}`,
  });
  await box.fill("Hades");
  await box.press("Enter");
  await expect(titles(page)).toHaveText(["Hades"]);

  await share(page);
  for (const text of [
    "1 List and 1 Card, with",
    "Never included: your Piles",
    "without signing in",
    "an encrypted copy it can’t read",
    "about 5 more days",
  ])
    await expect(dialog(page)).toContainText(text);
  await expect(dialog(page).getByLabel("Link works for")).toHaveValue("12");
  await inDialog(page, "Make link").click();
  await expect(inDialog(page, "Copy link")).toBeFocused();
  await expect(dialog(page)).toContainText("(12 h left)");
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByText("Copied")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(
    /^http:\/\/127\.0\.0\.1:\d+\/share\/[\w-]{10}#[\w-]{22}$/,
  );

  const viewer = await visit(browser, url);
  await expect(titles(viewer)).toHaveText(["Hades"]);

  // Listed after a reload too.
  await page.reload();
  await share(page);
  await expect(dialog(page).getByRole("listitem")).toHaveCount(1);
  await expect(dialog(page).getByRole("listitem")).toContainText(
    /Made today at .* · (12 h|11 h 59 min) left/,
  );
  await inDialog(page, /^Delete link 1/).click();
  await expect(dialog(page).getByRole("listitem")).toHaveCount(0);
  await expect(inDialog(page, "Cancel")).toBeFocused();
  await viewer.reload();
  await expect(viewer.getByRole("alert")).toHaveText(GONE);
  await viewer.context().close();
});

test("counts the Cards the filter hides, and shares them only when asked", async ({
  browser,
  page,
}) => {
  await open(page, saleState({ filter: { hasDemo: "include" } }));
  await expect(titles(page)).toHaveText(["Hades", "Tunic"]);
  await page.getByRole("searchbox", { name: "Search cards" }).fill("tunic");
  await share(page);
  await expect(dialog(page)).toContainText("2 Lists and 2 Cards, with");
  await expect(dialog(page)).toContainText("Your text search doesn’t count");
  await expect(dialog(page)).toContainText(
    "1 Card hidden by your filter is left out.",
  );
  const filtered = await visit(browser, await make(page));
  await expect(titles(filtered)).toHaveText(["Hades", "Tunic"]);

  await share(page);
  await dialog(page).getByRole("checkbox", { name: "Include it" }).check();
  await expect(dialog(page)).toContainText("2 Lists and 3 Cards, with");
  await expect(dialog(page)).toContainText(
    "1 Card hidden by your filter is included.",
  );
  const whole = await visit(browser, await make(page));
  await expect(titles(whole)).toHaveText(["Hades", "Tunic", "Celeste"]);

  // The choice isn't kept for the next link.
  await share(page);
  await expect(dialog(page)).toContainText("2 Lists and 2 Cards, with");
  await expect(dialog(page).getByRole("listitem")).toHaveCount(2);
  await filtered.context().close();
  await whole.context().close();
});

test("shares notes only when asked, and Checked unless turned off", async ({
  browser,
  page,
}) => {
  await open(page, saleState());
  await share(page);
  await expect(dialog(page)).toContainText("2 Lists and 3 Cards, with");
  await expect(dialog(page)).not.toContainText("hidden by your filter");
  await expect(dialog(page)).not.toContainText("text search");
  const usual = await visit(browser, await make(page));
  await expect(titles(usual)).toHaveCount(3);
  await expect(usual.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(usual.getByText("with Sam")).toHaveCount(0);

  await share(page);
  await dialog(page).getByRole("checkbox", { name: "Include notes" }).check();
  await dialog(page)
    .getByRole("checkbox", { name: "Show which Cards are checked" })
    .uncheck();
  const other = await visit(browser, await make(page));
  await expect(titles(other)).toHaveCount(3);
  await expect(other.getByText("with Sam")).toBeAttached();
  await expect(other.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await usual.context().close();
  await other.context().close();
});

test("says why a Board can't be shared", async ({ page }) => {
  await open(page, saleState({ filter: { earlyAccess: "include" } }));
  await share(page);
  await expect(dialog(page)).toContainText("Your filter hides every Card");
  await expect(inDialog(page, "Make link")).toBeDisabled();
  await dialog(page).getByRole("checkbox", { name: "Include them" }).check();
  await expect(inDialog(page, "Make link")).toBeEnabled();
  await page.keyboard.press("Escape");

  await boardPicker(page).click();
  await page.getByRole("button", { name: "Other", exact: true }).click();
  await share(page);
  await expect(dialog(page)).toContainText("This Board has no Cards yet");
  await expect(inDialog(page, "Make link")).toHaveCount(0);
});

test("a deleted Board takes its links along, and undo brings back only the Board", async ({
  browser,
  page,
}) => {
  await open(page, saleState());
  await share(page);
  const first = await visit(browser, await make(page));
  await share(page);
  const second = await visit(browser, await make(page));
  await expect(titles(first)).toHaveCount(3);

  // With no server to tell, the links wait for the app to open again.
  const api = `**${SHARES_PATH}/*`;
  await page.route(api, (route) => route.abort());
  await boardPicker(page).click();
  await page.getByRole("button", { name: "Delete Sale" }).click();
  await expect(
    page.getByText("Delete “Sale”? Its 2 Share links will stop working."),
  ).toBeVisible();
  const failed = page.waitForEvent("requestfailed");
  await page.getByRole("button", { name: "Delete board" }).click();
  await failed;
  await expect(page.getByText("could not be deleted yet")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(heading(page)).toHaveText("Sale");
  await share(page);
  await expect(dialog(page)).toContainText("2 Lists and 3 Cards, with");
  await expect(dialog(page).getByRole("listitem")).toHaveCount(0);

  await page.unroute(api);
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), SHARE_LINKS_KEY),
    )
    .toBeNull();
  await expect(heading(page)).toHaveText("Sale");
  for (const viewer of [first, second]) {
    await viewer.reload();
    await expect(viewer.getByRole("alert")).toHaveText(GONE);
    await viewer.context().close();
  }

  // With the server there, they go at once.
  await share(page);
  const third = await visit(browser, await make(page));
  await boardPicker(page).click();
  const gone = page.waitForResponse(api);
  await deleteBoard(page, "Sale");
  expect((await gone).status()).toBe(204);
  await third.reload();
  await expect(third.getByRole("alert")).toHaveText(GONE);
  await third.context().close();
});

test("a link's key and delete token are in no Backup, synced copy, request or log", async ({
  page,
}) => {
  const dropbox = new FakeDropbox();
  await dropbox.answer(page.context());
  const seen: string[] = [];
  page.on("console", (message) => seen.push(message.text()));
  page.on("request", (request) =>
    seen.push(
      `${request.url()} ${JSON.stringify(request.headers())} ${request.postData()}`,
    ),
  );
  await open(page, saleState());
  await share(page);
  const key = (await make(page)).split("#")[1]!;
  const stored = await page.evaluate(
    (name) => localStorage.getItem(name)!,
    SHARE_LINKS_KEY,
  );
  const [{ deleteToken }] = JSON.parse(stored) as [{ deleteToken: string }];
  expect(stored).toContain(key);

  await menu(page).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const backup = await readFile(await (await download).path(), "utf8");
  await menu(page).click();
  await page.getByRole("button", { name: "Sync with Dropbox…" }).click();
  await expect.poll(() => dropbox.file?.text).toContain("Celeste");
  for (const secret of [key, deleteToken])
    for (const text of [backup, dropbox.file!.text, ...seen])
      expect(text).not.toContain(secret);
});

test("says what went wrong, and tries again", async ({ page }) => {
  await open(page, saleState());
  await share(page);
  const alert = dialog(page).getByRole("alert");
  const answers: [Parameters<typeof page.route>[1], string][] = [
    [(route) => route.abort(), "can’t be reached"],
    [
      (route) =>
        route.fulfill({
          status: 429,
          json: { error: "You made too many links in the last hour." },
        }),
      "You made too many links",
    ],
    [
      (route) => route.fulfill({ status: 507, json: { error: "No room." } }),
      "No room.",
    ],
    [(route) => route.fulfill({ status: 413, json: {} }), "too large to share"],
    // Last, as the app then takes the session as ended.
    [(route) => route.fulfill({ status: 401, json: {} }), "session has ended"],
  ];
  for (const [answer, message] of answers) {
    await page.route(`**${SHARES_PATH}`, answer);
    await inDialog(page, "Make link").press("Enter");
    await expect(alert).toContainText(message);
    await expect(inDialog(page, "Make link")).toBeFocused();
    await page.unroute(`**${SHARES_PATH}`);
  }
  await expect(
    alert.getByRole("link", { name: "Sign in again" }),
  ).toBeVisible();
  await inDialog(page, "Make link").click();
  await expect(dialog(page)).toContainText("Your link is ready.");
  await expect(alert).toHaveCount(0);

  // A link that can't be deleted stays, and says so.
  await page.route(`**${SHARES_PATH}/*`, (route) => route.abort());
  const remove = inDialog(page, "Delete the new link");
  await remove.press("Enter");
  await expect(alert).toContainText("The link was not deleted.");
  await expect(remove).toBeFocused();
  await expect(dialog(page).getByLabel("Share link")).toBeVisible();

  // The next one starts without it.
  await page.keyboard.press("Escape");
  await share(page);
  await expect(alert).toHaveCount(0);
  await expect(inDialog(page, "Make link")).toBeVisible();
});

test("shares a locked Board from the keyboard alone", async ({ page }) => {
  await open(page, saleState({ locked: true }));
  await boardPicker(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Share board…" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    dialog(page).getByRole("checkbox", { name: "Include notes" }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(dialog(page).getByLabel("Link works for")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(inDialog(page, "Make link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(inDialog(page, "Copy link")).toBeFocused();
  await expect(dialog(page)).toContainText("(1 day left)");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(boardPicker(page)).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test("the dialog fits, and starts at its top", async ({ page }) => {
    await open(page, saleState({ filter: { hasDemo: "include" } }));
    await share(page);
    await expect(
      dialog(page).getByRole("heading", { name: "Share “Sale”" }),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await dialog(page).evaluate((element) => [
        element.scrollTop,
        element.scrollWidth - element.clientWidth,
      ]),
    ).toEqual([0, 0]);
    await inDialog(page, "Make link").tap();
    await expect(inDialog(page, "Copy link")).toBeInViewport({ ratio: 1 });
    await expect(dialog(page).getByLabel("Share link")).toBeInViewport({
      ratio: 1,
    });
  });
});
