import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * User flows of X3: the debug-only Inspector (SPEC §16). Links are inspected by a real server in debug
 * mode over a fixture page and recorded Source answers (`server/test/debug-server.ts`). The page is
 * opened with `?debug`, so the panel asks for the token as on a deployed server.
 */

const TOKEN = randomUUID();
const SERVER = fileURLToPath(
  new URL("../../server/test/debug-server.ts", import.meta.url),
);
const INSPECT = "**/api/inspect";

let server: ChildProcess;
let serverPort = 0;
let pageOrigin = "";

test.beforeAll(async () => {
  server = spawn(process.execPath, [SERVER], {
    env: { ...process.env, SORTPILE_DEBUG_TOKEN: TOKEN },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on("data", (chunk: Buffer) => {
      const ready = /READY (\d+) (\S+)/.exec(String(chunk));
      if (ready === null) return;
      serverPort = Number(ready[1]);
      pageOrigin = ready[2]!;
      resolve();
    });
    server.on("exit", (code) =>
      reject(new Error(`The debug server stopped with code ${code}.`)),
    );
  });
});

test.afterAll(() => {
  server.kill();
});

test.beforeEach(async ({ page }) => {
  await page.route(INSPECT, async (route) => {
    const response = await route.fetch({
      url: `http://127.0.0.1:${serverPort}/api/inspect`,
    });
    await route.fulfill({ response });
  });
  // No other test server answers previews: the Cards keep their URL faces.
  await page.route("**/api/previews", (route) =>
    route.fulfill({ json: { previews: {} } }),
  );
});

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Inspector" });
const toggle = (page: Page) =>
  page.getByRole("button", { name: "Inspector", exact: true });
const linkBox = (page: Page) =>
  panel(page).getByRole("textbox", { name: "Link" });
const separator = (page: Page) =>
  page.getByRole("separator", { name: "Resize Inspector" });

/** An inspection made up around its result, for what the debug server has no fixture for. */
const stubbed = (result: unknown) => ({
  summary: { challenge: { challenged: false, marks: [] }, timeMs: 1 },
  result,
  metadata: [],
  routing: {},
  requests: [],
});

/** The URLs the page asks for from the Inspector's folder: its chunk, in the dev server's form. */
function inspectorRequests(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/src/inspector/")) asked.push(request.url());
  });
  return asked;
}

async function openDebugApp(page: Page): Promise<void> {
  await page.goto("/?debug");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
}

async function useToken(page: Page, token: string): Promise<void> {
  await panel(page).getByLabel("Debug token").fill(token);
  await panel(page).getByRole("button", { name: "Use token" }).click();
}

test("without debug mode there is no toggle, no panel and no chunk", async ({
  page,
}) => {
  const asked = inspectorRequests(page);
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: "+ Add list" })).toBeVisible();
  await expect(toggle(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("a pasted link is inspected once the token is given, and the token is asked once per tab", async ({
  page,
}) => {
  const asked = inspectorRequests(page);
  await openDebugApp(page);
  expect(asked.length).toBeGreaterThan(0);
  await expect(panel(page)).toBeHidden();
  await toggle(page).click();
  await expect(panel(page)).toBeVisible();

  const link = `${pageOrigin}/lamp`;
  await linkBox(page).fill(link);
  await panel(page)
    .getByRole("button", { name: "Inspect", exact: true })
    .click();
  await useToken(page, TOKEN);

  await expect(panel(page)).toContainText(
    /generic · HTTP 200 · not challenged/,
  );
  // Result and Metadata are open, Routing and Requests collapsed.
  await expect(panel(page)).toContainText("Fixture Lamp");
  await expect(
    panel(page).getByRole("cell", { name: "<img src=x onerror=alert(1)>" }),
  ).toBeVisible();
  await expect(panel(page)).toContainText('"@type": "Product"');
  await expect(panel(page)).not.toContainText("never shows");
  await expect(panel(page).locator("img")).toHaveCount(0);
  // An unsafe URL from the page is text, never a link.
  await expect(panel(page)).toContainText("javascript:alert(1)");
  await expect(panel(page).locator('a[href^="javascript:"]')).toHaveCount(0);
  const headings = panel(page).locator("details.section > summary");
  await expect(headings).toHaveText([
    "Result",
    "Metadata",
    "Routing",
    /^Requests \(\d+\)$/,
  ]);
  await expect(
    panel(page).locator("details.section").nth(2),
  ).not.toHaveAttribute("open");
  await expect(
    panel(page).locator("details.section").nth(3),
  ).not.toHaveAttribute("open");

  // The token stays in this tab: after a reload it isn't asked again.
  await page.reload();
  await expect(panel(page)).toBeHidden();
  await toggle(page).click();
  await expect(panel(page).getByLabel("Debug token")).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.stringify(Object.entries(localStorage))),
  ).not.toContain(TOKEN);
});

test("a wrong token gets the server's debug-off message, and can be typed again", async ({
  page,
}) => {
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, "not-the-token");
  await linkBox(page).fill(`${pageOrigin}/lamp`);
  await linkBox(page).press("Enter");
  await expect(panel(page).getByRole("alert")).toHaveText(
    "Debug mode is off on this server",
  );
  await panel(page).getByRole("button", { name: "Change token" }).click();
  await useToken(page, TOKEN);
  await expect(panel(page)).toContainText("Fixture Lamp");
});

test("a token that no header can carry can be typed again", async ({
  page,
}) => {
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, "“quoted”");
  await linkBox(page).fill(`${pageOrigin}/lamp`);
  await linkBox(page).press("Enter");
  await expect(panel(page).getByRole("alert")).toBeVisible();
  await panel(page).getByRole("button", { name: "Change token" }).click();
  await useToken(page, TOKEN);
  await expect(panel(page)).toContainText("Fixture Lamp");
});

test("Copy as JSON copies the whole inspection", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  const answered = page.waitForResponse(INSPECT);
  await linkBox(page).fill(`${pageOrigin}/lamp`);
  await linkBox(page).press("Enter");
  const inspection: unknown = await (await answered).json();
  await panel(page).getByRole("button", { name: "Copy as JSON" }).click();
  await expect(panel(page)).toContainText("Copied");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(copied)).toEqual(inspection);
  expect(copied).not.toContain(TOKEN);
});

test("a new inspection replaces a running one, whose late answer is dropped", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let lateDone = () => {};
  const late = new Promise<void>((resolve) => (lateDone = resolve));
  await page.route(INSPECT, async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    if (url.endsWith("/slow")) await held;
    const preview = { title: `Answer for ${url}` };
    const inspection = stubbed({ target: "item", preview });
    // The page has dropped the slow request, so answering it may fail.
    await route.fulfill({ json: inspection }).catch(() => undefined);
    if (url.endsWith("/slow")) lateDone();
  });
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  await linkBox(page).fill("https://store.example/slow");
  await linkBox(page).press("Enter");
  await expect(panel(page)).toContainText("Inspecting…");
  await linkBox(page).fill("https://store.example/quick");
  await linkBox(page).press("Enter");
  const quick = "Answer for https://store.example/quick";
  await expect(panel(page)).toContainText(quick);
  release();
  await late;
  await expect(panel(page)).toContainText(quick);
  await expect(panel(page)).not.toContainText(
    "Answer for https://store.example/slow",
  );
  await expect(panel(page)).not.toContainText("Inspecting…");
});

test("the panel resizes by its left edge, and its width survives a reload", async ({
  page,
}) => {
  await openDebugApp(page);
  await toggle(page).click();
  const width = () => panel(page).evaluate((el) => el.clientWidth + 1);
  expect(await width()).toBe(400);
  await separator(page).press("ArrowLeft");
  expect(await width()).toBe(416);
  await separator(page).press("End");
  expect(await width()).toBe(800);
  await separator(page).press("Home");
  expect(await width()).toBe(280);

  const box = (await separator(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // The panel's right edge is the window's: the width follows the pointer's distance from it.
  const right = page.viewportSize()!.width;
  await page.mouse.move(right - 380, box.y + box.height / 2);
  await page.mouse.up();
  await expect.poll(width).toBe(380);

  await page.reload();
  await toggle(page).click();
  expect(await width()).toBe(380);
  await separator(page).dblclick();
  expect(await width()).toBe(400);
  await panel(page).getByRole("button", { name: "Hide Inspector" }).click();
  await expect(panel(page)).toBeHidden();
});

test("the Item editor opens the Inspector filled in, and keeps unsaved changes", async ({
  page,
}) => {
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  await panel(page).getByRole("button", { name: "Hide Inspector" }).click();

  const link = `${pageOrigin}/lamp`;
  const add = page.getByRole("textbox", { name: "Add card to Next" });
  await add.fill(link);
  await add.press("Enter");
  await add.blur();
  const card = page.locator(".cards > .card");
  await card.dblclick();
  const dialog = page.getByRole("dialog", { name: "Edit card" });
  await dialog.getByRole("textbox", { name: "Note" }).fill("Mine");
  await dialog.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Save or cancel your changes before inspecting.",
  );
  await dialog.getByRole("textbox", { name: "Note" }).fill("");
  // An amount that isn't one can't be saved, but is still a draft to keep.
  const price = dialog.getByRole("textbox", { name: "Price", exact: true });
  await price.fill("abc");
  await dialog.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(price).toHaveValue("abc");
  await price.fill("");
  await dialog.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(linkBox(page)).toHaveValue(link);
  await expect(panel(page)).toContainText("Fixture Lamp");
});

test("a Source Pile's Inspect Source inspects its profile, and a row its Item link", async ({
  page,
}) => {
  const STEAM_ID = "76500000000000001";
  const ITEM = "https://store.steampowered.com/app/620/";
  const json = (route: Route, body: unknown) => route.fulfill({ json: body });
  await page.route("**/api/steam/resolve?*", (route) =>
    json(route, { steamId: STEAM_ID, personaName: "Example Player" }),
  );
  await page.route("**/api/steam/wishlist?*", (route) =>
    json(route, { items: [{ appid: 620, priority: 0 }] }),
  );
  const bodies: { url: string; kind?: string }[] = [];
  await page.route(INSPECT, (route) => {
    const body = route.request().postDataJSON() as (typeof bodies)[number];
    bodies.push(body);
    // The profile goes to the debug server; the store page is nobody's fixture.
    return body.url === ITEM
      ? json(route, stubbed({ target: "item", preview: { title: "A game" } }))
      : route.fallback();
  });

  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Steam profile" }).fill(STEAM_ID);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);

  await page
    .getByRole("button", { name: /^Pile menu: Steam wishlist/ })
    .click();
  await page.getByRole("button", { name: "Inspect Source" }).click();
  const profile = `https://steamcommunity.com/profiles/${STEAM_ID}`;
  await expect(linkBox(page)).toHaveValue(profile);
  await expect(
    panel(page).getByRole("combobox", { name: "Source kind" }),
  ).toHaveValue("steam-wishlist");
  await expect(panel(page)).toContainText("steam-wishlist · HTTP 200");
  await expect(panel(page)).toContainText("5 delivered");
  expect(bodies[0]).toMatchObject({ url: profile, kind: "steam-wishlist" });

  await panel(page)
    .getByRole("button", { name: `Inspect ${ITEM}` })
    .click();
  await expect(linkBox(page)).toHaveValue(ITEM);
  await expect(panel(page)).toContainText("A game");
  expect(bodies.at(-1)).not.toHaveProperty("kind");
});

test("a profile link shows every Source kind it supports, whatever its answers hold", async ({
  page,
}) => {
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  const inspectLink = async (link: string) => {
    await linkBox(page).fill(link);
    await linkBox(page).press("Enter");
  };

  await inspectLink("gog.com/u/gog-test-user");
  await expect(panel(page)).toContainText(
    "gog-library, gog-wishlist · HTTP 200",
  );
  await expect(panel(page)).toContainText("2 delivered");
  await expect(panel(page)).toContainText("6 delivered");

  // The feed is XML in a block of JSON's kind: shown as it came.
  await inspectLink("https://letterboxd.com/filmfan_demo/");
  await expect(panel(page)).toContainText("letterboxd-diary · HTTP 200");
  await expect(panel(page)).toContainText("8 delivered");
  await expect(
    panel(page).locator("pre").filter({ hasText: "<?xml" }),
  ).toBeVisible();

  await inspectLink("https://letterboxd.com/filmfan_demo/list/favourites/");
  await expect(panel(page)).toContainText("letterboxd-zip · no requests");
  await expect(panel(page)).toContainText("read from the member's export");
});

test("a row's unsafe URL is neither a link nor inspectable", async ({
  page,
}) => {
  const row = { itemUrl: "javascript:alert(1)", row: { appid: 1 } };
  await page.route(INSPECT, (route) =>
    route.fulfill({
      json: stubbed({
        target: "source",
        kinds: [{ kind: "steam-wishlist", delivered: 1, rows: [row] }],
      }),
    }),
  );
  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  await linkBox(page).fill("https://steamcommunity.com/id/example");
  await linkBox(page).press("Enter");
  await expect(panel(page)).toContainText("javascript:alert(1)");
  await expect(panel(page).locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(
    panel(page).getByRole("button", { name: "Inspect javascript:alert(1)" }),
  ).toHaveCount(0);
});
