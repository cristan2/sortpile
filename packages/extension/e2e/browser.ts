import { MY_PILE_ID } from "@sortpile/core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chromium,
  expect,
  test as base,
  type BrowserContext,
  type Page,
  type Worker,
} from "@playwright/test";
import { SORTPILE_PORT } from "./ports.ts";

const EXTENSION = fileURLToPath(
  new URL("../dist/chromium-dev", import.meta.url),
);
export const SORTPILE = `http://127.0.0.1:${SORTPILE_PORT}/`;

/** A shop page, at an address the extension has no access to before a click. */
export const LAMP = "https://shop.example/lamp?utm_source=mail&size=2";

/** Starts Chromium with the extension, and with no way to the network but the local sortpile. */
export async function launch(
  profile: string,
  installed = true,
): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    // Playwright turns extensions off, unless one is loaded from the start.
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      ...(installed
        ? [
            `--disable-extensions-except=${EXTENSION}`,
            `--load-extension=${EXTENSION}`,
          ]
        : []),
      // For `clickIcon` and `install`.
      "--enable-unsafe-extension-debugging",
    ],
  });
  await context.route(/^https?:/, (route) =>
    route.request().url().startsWith(SORTPILE) &&
    !new URL(route.request().url()).pathname.startsWith("/api/")
      ? route.continue()
      : route.fulfill({ status: 503, body: "" }),
  );
  await context.route("https://shop.example/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name.endsWith(".png"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>`,
      });
    return route.fulfill({
      contentType: "text/html",
      body: `<title>${name}s</title>
        <meta property="og:site_name" content="Shop">
        <script type="application/ld+json">${JSON.stringify({
          "@type": "Product",
          name: `Desk ${name}`,
          image: `/${name}.png`,
          offers: { "@type": "Offer", price: "39.99", priceCurrency: "EUR" },
        })}</script>
        <h1>Desk ${name}</h1><img src="/${name}.png"><img src="/side.png">`,
    });
  });
  return context;
}

export const test = base.extend<{
  /** False starts the browser without the extension, for `install`. */
  installed: boolean;
  /** The folder of the browser's profile. */
  profile: string;
  context: BrowserContext;
  worker: Worker;
}>({
  installed: [true, { option: true }],
  // eslint-disable-next-line no-empty-pattern
  profile: async ({}, use) => {
    const profile = mkdtempSync(join(tmpdir(), "sortpile-extension-"));
    await use(profile);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  },
  context: async ({ profile, installed }, use) => {
    const context = await launch(profile, installed);
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    await use(await workerOf(context));
  },
});

/** The extension's background script, once it runs. */
export async function workerOf(context: BrowserContext): Promise<Worker> {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  return whenRunning(worker);
}

/** The browser drops a click that comes before the background script has run for the first time. */
async function whenRunning(worker: Worker): Promise<Worker> {
  await expect
    .poll(() => worker.evaluate(() => chrome.action.onClicked.hasListeners()))
    .toBe(true);
  return worker;
}

/** Clicks the extension's icon with `page` in front, which gives it access to that page as a real click does. */
export async function clickIcon(page: Page, worker: Worker): Promise<void> {
  await page.bringToFront();
  const session = await page.context().browser()!.newBrowserCDPSession();
  const { targetInfos } = await session.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  });
  await session.send("Extensions.triggerAction", {
    id: new URL(worker.url()).host,
    targetId: targetInfos.find(({ url }) => url === page.url())!.targetId,
  });
}

/** Installs the extension in a browser that is open already. */
export async function install(context: BrowserContext): Promise<Worker> {
  const session = await context.browser()!.newBrowserCDPSession();
  const started = context.waitForEvent("serviceworker");
  await session.send("Extensions.loadUnpacked", { path: EXTENSION });
  return whenRunning(await started);
}

/** What the icon's badge says. */
export const badge = (worker: Worker) =>
  worker.evaluate(() => chrome.action.getBadgeText({}));

/** Turns the save panel off and makes no Board the default, so that a click asks nothing. */
export async function withoutMenu(worker: Worker): Promise<void> {
  await worker.evaluate(
    (boardId) =>
      chrome.storage.local.set({
        showCard: false,
        defaults: { boardId, listIds: {} },
      }),
    MY_PILE_ID,
  );
  await expect
    .poll(() => worker.evaluate(() => chrome.action.getPopup({})))
    .toBe("");
}
