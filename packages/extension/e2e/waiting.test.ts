import { WELCOME_PATH } from "@sortpile/core";
import { expect, type BrowserContext, type Worker } from "@playwright/test";
import {
  badge,
  clickIcon,
  launch,
  SORTPILE,
  test,
  withoutMenu,
  workerOf,
} from "./browser.ts";

/** Saves the shop's page of that name with a click. */
async function savePage(context: BrowserContext, worker: Worker, name: string) {
  const page = await context.newPage();
  await page.goto(`https://shop.example/${name}`);
  await clickIcon(page, worker);
  return page;
}

/** What the icon's tooltip says. */
const title = (worker: Worker) =>
  worker.evaluate(() => chrome.action.getTitle({}));

test("pages saved with sortpile closed wait, also through a restart, and are added once each as it opens", async ({
  profile,
}) => {
  let context = await launch(profile);
  let worker = await workerOf(context);
  await withoutMenu(worker);
  for (const [index, name] of ["lamp", "chair", "shelf"].entries()) {
    await savePage(context, worker, name);
    await expect.poll(() => badge(worker)).toBe(String(index + 1));
  }
  await context.close();

  context = await launch(profile);
  worker = await workerOf(context);
  await expect.poll(() => badge(worker)).toBe("3");
  expect(await title(worker)).toContain(
    "3 pages are waiting. Open sortpile to save them.",
  );
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  await expect.poll(() => badge(worker)).toBe("");
  await expect(sortpile.locator("li.item")).toHaveCount(3);
  expect(await title(worker)).toBe("Save to sortpile");
  // Nothing comes again.
  await sortpile.reload();
  await savePage(context, worker, "table");
  await expect(sortpile.locator("li.item")).toHaveCount(4);
  await expect.poll(() => badge(worker)).toBe("");
  await expect(sortpile.locator("li.item")).toHaveCount(4);
  await context.close();
});

test("pages wait while the open sortpile doesn't take them, such as signed out, and the settings list them", async ({
  context,
  worker,
}) => {
  await withoutMenu(worker);
  // A page at sortpile's address that isn't the app, as this server, without access control, has none of its own.
  const welcome = new URL(WELCOME_PATH, SORTPILE).href;
  await context.route(welcome, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>sortpile</h1>" }),
  );
  const landing = await context.newPage();
  await landing.goto(welcome);
  await savePage(context, worker, "lamp");
  await expect.poll(() => badge(worker), { timeout: 8_000 }).toBe("1");
  await savePage(context, worker, "chair");
  await expect.poll(() => badge(worker), { timeout: 8_000 }).toBe("2");

  const settings = await context.newPage();
  await settings.goto(new URL("/settings.html", worker.url()).href);
  await expect(settings.getByText("2 pages are waiting.")).toBeVisible();
  await expect(settings.getByRole("listitem")).toHaveText([
    /Desk lamp/,
    /Desk chair/,
  ]);
  await settings.getByRole("button", { name: "Remove Desk lamp" }).click();
  await expect(settings.getByText("1 page is waiting.")).toBeVisible();
  await expect.poll(() => badge(worker)).toBe("1");

  await landing.goto(SORTPILE);
  await expect.poll(() => badge(worker)).toBe("");
  await expect(landing.locator("li.item")).toHaveText([/Desk chair/]);
  await expect(settings.getByRole("listitem")).toHaveCount(0);
});

test("a page that waits is handed over when the user turns to a sortpile that is open already", async ({
  context,
  worker,
}) => {
  const sortpile = await context.newPage();
  await sortpile.goto(SORTPILE);
  // As one left by an answer that was lost.
  await worker.evaluate(() =>
    chrome.storage.local.set({
      "waiting:a": {
        page: {
          id: "a",
          targetUrl: "https://shop.example/lamp",
          pile: "my-pile",
        },
        since: 1,
      },
    }),
  );
  await expect.poll(() => badge(worker)).toBe("1");
  // Simulated, as Playwright keeps every page focused.
  await sortpile.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => badge(worker)).toBe("");
  await expect(sortpile.locator("li.item")).toHaveCount(1);
});
