import {
  DELETE_TOKEN_HEADER,
  SHARED_COPY_VERSION,
  SHARES_PATH,
  type NewShareRequest,
  type NewShareResponse,
  type SharedCopy,
} from "@sortpile/core";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import {
  encryptCopy,
  newDeleteToken,
  shareLinkUrl,
} from "../src/share/encryption.ts";
import { dragTo } from "./pointer.ts";
import { DEV_PORT, GATED_PORT } from "./ports.ts";
import { PASSWORD } from "./sign-in.ts";
import { startOnBoard } from "./start.ts";

/**
 * The page of a Share link (SPEC §13.4), as built and served by the real server with access control on.
 * Someone signed in makes each link through the API, and the page opens in a browser with no session.
 */

const ORIGIN = `http://127.0.0.1:${GATED_PORT}`;
/** Where the server keeps the links: it runs in the repository's root. */
const SHARES_FILE = fileURLToPath(
  new URL("../../../data/shares.db", import.meta.url),
);
const IMAGES = "https://images.example";
const PHONE = { width: 390, height: 780 };
const GONE = "This link has expired or was deleted.";
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.use({ baseURL: ORIGIN });

const COPY: SharedCopy = {
  version: SHARED_COPY_VERSION,
  name: "Evenings",
  compact: false,
  columns: [
    {
      lists: [
        {
          title: "Play next",
          color: "teal",
          cards: [
            {
              targetUrl: "https://store.example/hades",
              title: "Hades",
              type: "game",
              site: "Example Store",
              imageUrl: `${IMAGES}/hades.png`,
              rating: 93,
              storeFacts: { hasDemo: true },
              completionTimes: { normally: 72000 },
              note: "with the lights off",
            },
            {
              targetUrl: "https://store.example/tunic",
              title: "Tunic",
              type: "game",
              site: "Example Store",
              storeFacts: { hasDemo: false },
              checked: true,
              color: "green",
            },
            { text: "<b>Ask Sam</b> about co-op night" },
          ],
        },
        { title: "Later", cards: [{ text: "Celeste" }] },
      ],
    },
    {
      lists: [
        {
          title: "Films",
          cards: [
            {
              targetUrl: "https://films.example/1",
              title: "Night Ferry",
              type: "film",
              site: "Films",
              runtime: 136,
            },
          ],
        },
      ],
    },
  ],
};

interface Link {
  readonly url: string;
  readonly key: string;
  readonly id: string;
  /** Deletes the link, as the browser that made it can. */
  readonly remove: () => Promise<void>;
}

/** Signs in and makes a link through the API, in a browser of its own unless given a page. */
async function makeLink(browser: Browser, maker?: Page): Promise<Link> {
  const page = maker ?? (await browser.newPage({ baseURL: ORIGIN }));
  await page.goto("/");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("button", { name: "Menu", exact: true }),
  ).toBeVisible();
  const { encryptedCopy, key } = await encryptCopy(COPY);
  const { token, hash } = await newDeleteToken();
  const data: NewShareRequest = {
    encryptedCopy,
    lifetimeHours: 1,
    deleteTokenHash: hash,
  };
  const made = await page.request.post(SHARES_PATH, { data });
  expect(made.status()).toBe(201);
  const { id } = (await made.json()) as NewShareResponse;
  const remove = async () => {
    const response = await fetch(`${ORIGIN}${SHARES_PATH}/${id}`, {
      method: "DELETE",
      headers: { [DELETE_TOKEN_HEADER]: token },
    });
    expect(response.status).toBe(204);
  };
  if (maker === undefined) await page.close();
  return { url: shareLinkUrl(ORIGIN, id, key), key, id, remove };
}

/** What most tests open: each only reads it. */
let link: Link;
test.beforeAll(async ({ browser }) => {
  link = await makeLink(browser);
});
test.afterAll(() => link.remove());

/** No test asks a real site for a picture. */
test.beforeEach(({ context }) =>
  context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }),
  ),
);

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const card = (page: Page, title: string) =>
  page.locator(".card", { hasText: title });
const titles = (page: Page) => page.locator(".card .title");
const ALL = [
  "Hades",
  "Tunic",
  "<b>Ask Sam</b> about co-op night",
  "Celeste",
  "Night Ferry",
];

/** All that the site keeps in this browser: each IndexedDB database's records, and `localStorage`. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const databases: Record<string, unknown> = {};
    for (const { name } of await indexedDB.databases()) {
      const db = await answer(indexedDB.open(name!));
      for (const store of db.objectStoreNames) {
        const records = db.transaction(store).objectStore(store);
        databases[`${name} ${store}`] = await answer(records.getAll());
      }
      db.close();
    }
    return JSON.stringify([databases, Object.entries(localStorage).sort()]);
  });

/** Uses everything on the page that chooses how the Board shows. */
async function useControls(page: Page): Promise<void> {
  await page.getByRole("checkbox", { name: "Compact view" }).check();
  await page.getByRole("button", { name: "Collapse list" }).first().click();
  await expect(titles(page)).toHaveText(["Celeste", "Night Ferry"]);
  await page
    .getByRole("separator", { name: "Resize column Films" })
    .press("ArrowRight");
  await page.getByRole("searchbox", { name: "Search cards" }).fill("ferry");
  await expect(titles(page)).toHaveText(["Night Ferry"]);
}

test("shows the Lists and Cards to someone with no session, and asks for nothing but the copy and pictures", async ({
  page,
}) => {
  const requests: { url: string; referer: string | undefined }[] = [];
  page.on("request", (request) =>
    requests.push({
      url: request.url(),
      referer: request.headers()["referer"],
    }),
  );
  const logged: string[] = [];
  page.on("console", (message) => logged.push(message.text()));
  await page.addInitScript(() => {
    const opened: string[] = [];
    Object.assign(window, { opened });
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      opened.push(name);
      return open(name, version);
    };
  });
  const response = await page.goto(link.url);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Evenings");
  await expect(titles(page)).toHaveText(ALL);
  await expect(list(page, "Play next").locator(".count")).toHaveText("(3)");
  const hades = card(page, "Hades");
  await expect(card(page, "Night Ferry").locator(".facts")).toHaveText(
    "Films · 2 h 16 min",
  );
  await expect(hades.locator(".facts")).toHaveText(
    "Example Store · ★\u00a093 · 20 h",
  );
  await expect(hades.locator(".image")).toBeVisible();
  await expect(hades.getByText("Note: with the lights off")).toBeAttached();
  await expect(hades.getByRole("link")).toHaveAttribute(
    "href",
    "https://store.example/hades",
  );
  await expect(card(page, "Tunic").getByRole("checkbox")).toBeChecked();
  // The copy says nothing of Piles, for a screen reader either.
  await expect(page.getByRole("img", { name: /pile/i })).toHaveCount(0);

  await expect(
    page.getByText(/^Shared copy from .*\d{4}, available until .*\d{4}.*:\d\d/),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Made with sortpile" }),
  ).toHaveAttribute("href", "/welcome");
  await expect(page.getByRole("img", { name: "TMDB" })).toBeVisible();
  await expect(page.getByText("endorsed or certified by TMDB")).toBeVisible();

  await useControls(page);
  await page.waitForLoadState("networkidle");
  const asked = requests.filter(({ url }) => !url.startsWith("data:"));
  for (const { url, referer } of asked) {
    const { origin, pathname } = new URL(url);
    expect([
      `${ORIGIN}/share/${link.id}`,
      `${ORIGIN}${SHARES_PATH}/${link.id}`,
      `${IMAGES}/hades.png`,
      `${ORIGIN}/assets/`,
    ]).toContain(
      pathname.startsWith("/assets/") ? `${origin}/assets/` : origin + pathname,
    );
    expect(url).not.toContain(link.key);
    expect(referer).toBeUndefined();
  }
  expect(asked.filter(({ url }) => url.includes("/api/"))).toHaveLength(1);
  expect(logged.join("\n")).not.toContain(link.key);

  expect(
    await page.evaluate(() => (window as { opened?: string[] }).opened),
  ).toEqual([]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  expect(await page.context().cookies()).toEqual([]);
});

test("leaves the visitor's own Boards as they were, and keeps nothing of what they chose", async ({
  browser,
  page,
}) => {
  const own = await makeLink(browser, page);
  await startOnBoard(page, "Mine");
  await page.getByRole("button", { name: "+ Add list" }).click();
  await page.getByRole("textbox", { name: "New list title" }).fill("Kept");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Collapse list" }).click();
  await page
    .getByRole("separator", { name: "Resize column Kept" })
    .press("ArrowRight");
  const before = await stored(page);
  expect(before).toContain("Kept");
  expect(before).toContain("sortpile.collapsedLists");
  expect(before).toContain("sortpile.columnWidths");

  await page.goto(own.url);
  await expect(titles(page)).toHaveText(ALL);
  await useControls(page);
  expect(await stored(page)).toBe(before);

  await page.reload();
  await expect(titles(page)).toHaveText(ALL);
  await expect(page.locator(".board")).not.toHaveClass(/compact/);
  await own.remove();
});

test("nothing on the page changes the Board", async ({ page }) => {
  await page.goto(link.url);
  const hades = card(page, "Hades");
  await expect(hades).toBeVisible();
  for (const name of [/^List menu/, "+ Add list", "Lock board", "Menu", "Undo"])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);

  const before = await page.locator(".board").innerHTML();
  await hades.hover();
  await expect(hades.locator(".delete")).toBeHidden();
  // Forced, as Playwright waits for what is aria-disabled to be enabled.
  await hades.locator(".rank").click({ force: true });
  await hades.locator(".details").dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await hades.focus();
  for (const key of [
    "Space",
    "Enter",
    "Delete",
    "Control+Delete",
    "ArrowRight",
    "Shift+ArrowDown",
    "Control+z",
    "Control+y",
  ])
    await page.keyboard.press(key);
  await dragTo(page, hades, list(page, "Films"));
  await dragTo(
    page,
    list(page, "Play next").locator("header .count"),
    list(page, "Films"),
    "after",
    "horizontal",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(titles(page)).toHaveText(ALL);
  expect(await page.locator(".board").innerHTML()).toBe(before);
});

test("search, filter, Compact view, Simple view and collapse work", async ({
  page,
}) => {
  await page.goto(link.url);
  await expect(titles(page)).toHaveText(ALL);

  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await expect(search).toBeFocused();
  await search.fill("lights");
  await expect(titles(page)).toHaveText(["Hades"]);
  await expect(list(page, "Play next").locator(".count")).toHaveText("(1/3)");
  await search.press("Escape");
  await expect(titles(page)).toHaveText(ALL);

  await page.getByRole("button", { name: "Filter Evenings" }).click();
  await page
    .getByRole("radiogroup", { name: "Has demo" })
    .getByText("Include")
    .click();
  await expect(titles(page)).toHaveText(["Hades"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Has demo", exact: true }).click();
  await expect(titles(page)).toHaveText(ALL);

  const compact = page.getByRole("checkbox", { name: "Compact view" });
  await compact.check();
  await expect(card(page, "Hades").locator(".image")).toBeHidden();
  await page.getByRole("checkbox", { name: "Simple view" }).check();
  await expect(compact).not.toBeChecked();
  await expect(page.locator(".board")).toHaveClass(/simple/);
  await page.getByRole("checkbox", { name: "Simple view" }).uncheck();
  await expect(card(page, "Hades").locator(".image")).toBeVisible();

  const later = list(page, "Later");
  await later.getByRole("button", { name: "Collapse list" }).click();
  await expect(later.locator(".card")).toHaveCount(0);
  await later.getByRole("button", { name: "Expand list" }).click();
  await expect(later.locator(".card")).toHaveCount(1);
});

test("an ended, deleted, unknown, keyless or wrong-key link shows the one message", async ({
  browser,
  page,
}) => {
  const deleted = await makeLink(browser);
  await deleted.remove();
  // No link is short enough to wait for, so its end is moved to the past in the server's own file.
  const ended = await makeLink(browser);
  const shares = new DatabaseSync(SHARES_FILE, { timeout: 5000 });
  shares.prepare("UPDATE shares SET expires_at = 1 WHERE id = ?").run(ended.id);
  shares.close();
  const pages = `${ORIGIN}/share/`;
  for (const url of [
    ended.url,
    deleted.url,
    `${pages}nosuchlink#${link.key}`,
    `${pages}${link.id}`,
    `${pages}${link.id}#AAAAAAAAAAAAAAAAAAAAAA`,
    pages,
  ]) {
    // From another page each time, as a change after `#` alone loads nothing.
    await page.goto("about:blank");
    await page.goto(url);
    await expect(page.getByRole("alert")).toHaveText(GONE);
    await expect(page.locator(".card")).toHaveCount(0);
    await expect(page.getByText("Shared copy from")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Made with sortpile" }),
    ).toBeVisible();
  }
  // The right key, put into the address of the page that is open.
  await page.goto(`${pages}${link.id}`);
  await expect(page.getByRole("alert")).toHaveText(GONE);
  await page.evaluate((key) => (location.hash = key), link.key);
  await expect(titles(page)).toHaveText(ALL);
});

test("says when the server can't be reached, and tries again", async ({
  page,
}) => {
  const api = `**${SHARES_PATH}/*`;
  await page.route(api, (route) => route.abort());
  await page.goto(link.url);
  await expect(page.getByRole("alert")).toContainText("can't be reached");
  await page.unroute(api);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(titles(page)).toHaveText(ALL);
});

test("has a general preview for a chat", async ({ request }) => {
  const html = await (await request.get(`/share/${link.id}`)).text();
  expect(html).toContain(
    '<meta property="og:title" content="A shared sortpile Board"',
  );
  expect(html).not.toContain("Evenings");
});

for (const colorScheme of ["light", "dark"] as const)
  test(`fits a phone, in the ${colorScheme} theme of its system`, async ({
    browser,
  }) => {
    const options: BrowserContextOptions = {
      viewport: PHONE,
      hasTouch: true,
      colorScheme,
    };
    const context = await browser.newContext(options);
    await context.route(`${IMAGES}/**`, (route) => route.abort());
    const page = await context.newPage();
    await page.goto(link.url);
    await expect(titles(page)).toHaveText(ALL);
    await expect(page.locator(".stacked-face .card")).toHaveCount(ALL.length);
    for (const name of ["Filter Evenings", "Made with sortpile"])
      await expect(
        page.getByRole(name.startsWith("Filter") ? "button" : "link", { name }),
      ).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ]),
    ).toEqual([PHONE.width, PHONE.height]);
    // On the narrowest phones too, the toggles stay on the line of the search box.
    await page.setViewportSize({ width: 360, height: PHONE.height });
    const search = (await page
      .getByRole("searchbox", { name: "Search cards" })
      .boundingBox())!;
    const last = (await page
      .getByRole("checkbox", { name: "Simple view", exact: true })
      .boundingBox())!;
    expect(last.y).toBeLessThan(search.y + search.height);
    const background = await page.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    );
    expect(background).toBe(
      colorScheme === "light" ? "rgb(236, 236, 236)" : "rgb(22, 22, 22)",
    );
    await context.close();
  });

test("the dev server has the page too", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${DEV_PORT}/share/abc`);
  await expect(page.getByRole("alert")).toHaveText(GONE);
});
