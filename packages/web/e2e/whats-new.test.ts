import { version } from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { SEED_DEMO_QUERY } from "../src/dev/seed.ts";
import { RELEASES_URL, SEEN_VERSION_KEY } from "../src/seenVersion.ts";

/** User flows of U41: the dot of a new version, and the links to its notes (SPEC §7.1, §12.9). */

const OLD_VERSION = "0.0.0";

const menuWithDot = (page: Page) =>
  page.getByRole("button", { name: "Menu, new version", exact: true });
const menuWithout = (page: Page) =>
  page.getByRole("button", { name: "Menu", exact: true });
const entry = (page: Page) =>
  page.getByRole("link", { name: `What's new in ${version}` });
const about = (page: Page) =>
  page.getByRole("dialog", { name: "About sortpile" });
const seenVersion = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), SEEN_VERSION_KEY);

/** Every address asked of GitHub, answered here. */
let asked: string[];

test.beforeEach(async ({ context }) => {
  asked = [];
  await context.route("https://github.com/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "Releases" });
  });
  // The demo's made-up links need no server.
  await context.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
});

/** Opens the app with an older version seen. */
async function openAfterUpdate(page: Page): Promise<void> {
  await page.goto("/");
  await expect(menuWithout(page)).toBeVisible();
  await page.evaluate(([key, old]) => localStorage.setItem(key, old), [
    SEEN_VERSION_KEY,
    OLD_VERSION,
  ] as const);
  await page.reload();
  await expect(menuWithDot(page)).toBeVisible();
}

async function expectNoNews(page: Page): Promise<void> {
  await expect(menuWithout(page)).toBeVisible();
  await expect(page.locator(".news-dot")).toHaveCount(0);
  await expect(entry(page)).toHaveCount(0);
}

test("a new user sees no dot, and none after a reload", async ({ page }) => {
  await page.goto("/");
  await expectNoNews(page);
  expect(await seenVersion(page)).toBe(version);
  await page.reload();
  await expectNoNews(page);
});

test("a user with data and no version stored sees the dot", async ({
  page,
}) => {
  await page.goto(`/?${SEED_DEMO_QUERY}`);
  await expect(menuWithDot(page).locator(".news-dot")).toBeVisible();
  expect(await seenVersion(page)).toBeNull();
});

test("What's new is first in the menu's last group, and opening it ends the news", async ({
  page,
}) => {
  await openAfterUpdate(page);
  await menuWithDot(page).click();
  await expect(entry(page).locator(".news-dot")).toBeVisible();
  await expect(page.locator("hr + a")).toHaveText(`What's new in ${version}`);
  await expect(page.locator("hr + a + button")).toHaveText("Source support");

  // Opening only the menu leaves it.
  await page.keyboard.press("Escape");
  await page.reload();
  await menuWithDot(page).click();
  expect(asked).toEqual([]);

  const opened = page.waitForEvent("popup");
  await entry(page).click();
  await expect(await opened).toHaveURL(RELEASES_URL);
  await expect(page.getByRole("button", { name: "About" })).toHaveCount(0);
  await expect(menuWithout(page)).toBeFocused();
  await expectNoNews(page);

  await page.reload();
  await menuWithout(page).click();
  await expect(page.getByRole("button", { name: "About" })).toBeVisible();
  await expectNoNews(page);
});

test("a middle click on What's new ends the news too", async ({
  page,
  context,
}) => {
  await openAfterUpdate(page);
  await menuWithDot(page).click();
  const opened = context.waitForEvent("page");
  await entry(page).click({ button: "middle" });
  await expect(await opened).toHaveURL(RELEASES_URL);
  await expectNoNews(page);
});

test("About always links to the notes, and only opening them ends the news", async ({
  page,
}) => {
  await openAfterUpdate(page);
  await menuWithDot(page).click();
  await page.getByRole("button", { name: "About" }).click();
  const link = about(page).getByRole("link", { name: "What's new" });
  await expect(link).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();

  await menuWithDot(page).click();
  await page.getByRole("button", { name: "About" }).click();
  const opened = page.waitForEvent("popup");
  await link.click();
  await expect(await opened).toHaveURL(RELEASES_URL);
  await page.keyboard.press("Escape");
  await expectNoNews(page);

  await page.reload();
  await expectNoNews(page);
  await menuWithout(page).click();
  await page.getByRole("button", { name: "About" }).click();
  await expect(link).toBeVisible();
});

test("with localStorage off, the app works and shows no dot", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage is off.", "SecurityError");
      },
    });
  });
  // With data, where nothing stored would mean news.
  await page.goto(`/?${SEED_DEMO_QUERY}`);
  await expect(page.getByRole("region", { name: "Play next" })).toBeVisible();
  await expectNoNews(page);
});

for (const [name, viewport] of [
  ["a desktop", { width: 1200, height: 800 }],
  ["a phone", { width: 375, height: 740 }],
] as const) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, hasTouch: viewport.width === 375 });

    test("the dot takes no room in the top bar, and stands out in both themes", async ({
      page,
    }) => {
      await openAfterUpdate(page);
      const bar = page.locator(".top-bar");
      const parts = bar.locator("button, h1, input");
      const places = () =>
        parts.evaluateAll((elements) =>
          elements.map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
      const before = await places();

      // Inside the button.
      const button = (await menuWithDot(page).boundingBox())!;
      const dot = (await page.locator(".news-dot").boundingBox())!;
      expect(dot.width).toBeGreaterThan(0);
      expect(dot.x).toBeGreaterThanOrEqual(button.x);
      expect(dot.x + dot.width).toBeLessThanOrEqual(button.x + button.width);
      expect(dot.y).toBeGreaterThanOrEqual(button.y);

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        expect(await contrastOfDot(page)).toBeGreaterThanOrEqual(3);
      }
      await page.emulateMedia({ colorScheme: null });

      await menuWithDot(page).click();
      const opened = page.waitForEvent("popup");
      await entry(page).click();
      await opened;
      await expectNoNews(page);
      expect(await places()).toEqual(before);

      if (viewport.width === 375) {
        // Two lines at most: whatever isn't on the first is on the line of the search box.
        const search = (await page
          .getByRole("searchbox", { name: "Search cards" })
          .boundingBox())!;
        const all = (await bar.boundingBox())!;
        const last = (await page
          .getByRole("checkbox", { name: "Show prices" })
          .boundingBox())!;
        expect(last.y).toBeLessThan(search.y + search.height);
        expect(all.y + all.height - (search.y + search.height)).toBeLessThan(
          search.height,
        );
      }
    });
  });
}

/** The WCAG contrast of the dot against the top bar, which shows through the menu's button. */
function contrastOfDot(page: Page): Promise<number> {
  return page.evaluate(() => {
    const luminance = (selector: string): number => {
      const color = getComputedStyle(
        document.querySelector(selector)!,
      ).backgroundColor;
      const [r, g, b] = color.match(/[\d.]+/g)!.map((channel) => {
        const c = Number(channel) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [dark, light] = [
      luminance(".news-dot"),
      luminance(".top-bar"),
    ].toSorted((a, b) => a - b);
    return (light! + 0.05) / (dark! + 0.05);
  });
}
