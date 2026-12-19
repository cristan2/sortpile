import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * User flows of X3: the debug-only Inspector (SPEC §16). Item links are inspected by a real server in
 * debug mode over a fixture page (`server/test/debug-server.ts`); Source answers are stubbed. The page
 * is opened with `?debug`, so the panel asks for the token as on a deployed server.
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
    const inspection = {
      summary: { challenge: { challenged: false, marks: [] }, timeMs: 1 },
      result: { target: "item", preview: { title: `Answer for ${url}` } },
      metadata: [],
      routing: { url },
      requests: [],
    };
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

test("a Source Pile's Inspect Source inspects its profile, and a 501 reads as a message", async ({
  page,
}) => {
  const STEAM_ID = "76500000000000001";
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, json: body });
  await page.route("**/api/steam/resolve?*", (route) =>
    json(route, { steamId: STEAM_ID, personaName: "Example Player" }),
  );
  await page.route("**/api/steam/wishlist?*", (route) =>
    json(route, { items: [{ appid: 620, priority: 0 }] }),
  );
  const bodies: unknown[] = [];
  let ready = false;
  await page.route(INSPECT, (route) => {
    bodies.push(route.request().postDataJSON());
    if (!ready)
      return json(
        route,
        { error: "Inspecting a Source link isn't built yet" },
        501,
      );
    return json(route, {
      summary: { challenge: { challenged: false, marks: [] }, timeMs: 1500 },
      result: {
        target: "source",
        kinds: [
          {
            kind: "steam-wishlist",
            delivered: 1,
            rows: [
              {
                itemUrl: "https://store.steampowered.com/app/620/",
                row: { appid: 620 },
              },
              { itemUrl: "javascript:alert(1)", row: { appid: 1 } },
            ],
          },
        ],
      },
      metadata: [],
      routing: { url: "https://steamcommunity.com/profiles/x" },
      requests: [],
    });
  });

  await openDebugApp(page);
  await toggle(page).click();
  await useToken(page, TOKEN);
  await page.getByRole("button", { name: "+ Add source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Steam profile" }).fill(STEAM_ID);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);

  const inspectSource = async () => {
    await page
      .getByRole("button", { name: /^Pile menu: Steam wishlist/ })
      .click();
    await page.getByRole("button", { name: "Inspect Source" }).click();
  };
  await inspectSource();
  const profile = `https://steamcommunity.com/profiles/${STEAM_ID}`;
  await expect(linkBox(page)).toHaveValue(profile);
  await expect(
    panel(page).getByRole("combobox", { name: "Source kind" }),
  ).toHaveValue("steam-wishlist");
  await expect(panel(page).getByRole("alert")).toHaveText(
    "Inspecting a Source link isn't built yet",
  );
  expect(bodies[0]).toMatchObject({ url: profile, kind: "steam-wishlist" });

  ready = true;
  await panel(page)
    .getByRole("button", { name: "Inspect", exact: true })
    .click();
  await expect(panel(page)).toContainText("steam-wishlist · no requests");
  await expect(panel(page)).toContainText("1 delivered");
  // A row's unsafe URL is neither a link nor inspectable as a row's Item link.
  await expect(panel(page).locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(
    panel(page).getByRole("button", { name: "Inspect javascript:alert(1)" }),
  ).toHaveCount(0);
  await panel(page)
    .getByRole("button", {
      name: "Inspect https://store.steampowered.com/app/620/",
    })
    .click();
  await expect(linkBox(page)).toHaveValue(
    "https://store.steampowered.com/app/620/",
  );
  expect(bodies.at(-1)).not.toHaveProperty("kind");
});
