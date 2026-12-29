import { expect, test, type Page } from "@playwright/test";
import { BUILT_PORT, GATED_PORT } from "./ports.ts";

/** The landing page of D4 (SPEC §7.10), as built and served by the real server. */

test.use({ baseURL: `http://127.0.0.1:${BUILT_PORT}` });

/** A phone's width, since people often open a first link on one. */
const PHONE = { width: 375, height: 740 };

const MESSAGES = {
  "signin-failed": /Steam didn’t confirm/,
  "wrong-password": /That isn’t the password/,
  blocked: /This Steam account can’t be used/,
  "too-many-attempts": /Too many attempts/,
};

const steamButton = (page: Page) =>
  page.getByRole("link", { name: "Sign in through Steam" });

test("shows what sortpile does and both ways in", async ({ page }) => {
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { name: "sortpile" })).toBeVisible();
  await expect(
    page.getByText("Your boards stay in your browser"),
  ).toBeVisible();
  await expect(
    page.getByText("looks up the links and profiles you add"),
  ).toBeVisible();
  await expect(page.getByText("Start by adding a source")).toBeVisible();
  await expect(page.getByText("GOG profiles are public")).toBeVisible();
  await expect(page.getByText("Still in development")).toBeVisible();
  await expect(page.getByText("or turn on Sync in the menu")).toBeVisible();
  await expect(page.getByText("endorsed or certified by TMDB")).toBeVisible();
  await expect(page.getByRole("link", { name: "Nullboard" })).toHaveAttribute(
    "href",
    "https://nullboard.io/preview",
  );
  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/cristan2/sortpile",
  );
  await expect(page.getByText("Not affiliated with Valve")).toBeVisible();
  await expect(page.getByText("keeps a cookie in this browser")).toBeVisible();
  await expect(page.getByText("sites see your IP address")).toBeVisible();

  // Decoration, so it has no name to find it by.
  const logo = page.locator("header img");
  await expect(logo).toHaveAttribute("src", /svg/);
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  const board = page.getByRole("img", { name: /A sortpile board/ });
  await expect
    .poll(() => board.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  await expect(steamButton(page)).toHaveAttribute("href", "/auth/steam");
  const password = page.getByLabel("Password");
  await expect(password).toBeHidden();
  await page.getByText("I have a password").click();
  await expect(password).toBeVisible();
  const form = page.locator("form");
  await expect(form).toHaveAttribute("action", "/auth/password");
  await expect(form).toHaveAttribute("method", "post");
});

test("shows the message its fragment names, and no other", async ({ page }) => {
  await page.goto("/welcome");
  for (const text of Object.values(MESSAGES))
    await expect(page.getByText(text)).toBeHidden();
  for (const id of Object.keys(MESSAGES)) {
    await page.goto(`/welcome#${id}`);
    for (const [other, text] of Object.entries(MESSAGES))
      await expect(page.getByText(text)).toBeVisible({ visible: other === id });
  }
});

test("opens the password's form when the password was wrong", async ({
  page,
}) => {
  await page.goto("/welcome/#wrong-password");
  await expect(page.locator("details")).toHaveAttribute("open");
  await expect(page.getByLabel("Password")).toBeFocused();
});

test("loads no script and nothing of the app", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.resourceType()));
  await page.goto("/welcome", { waitUntil: "networkidle" });
  expect(loaded).toContain("stylesheet");
  expect(loaded).not.toContain("script");
  // A preload is requested as something else, so the HTML is checked too.
  await expect(page.locator("script, link[rel=modulepreload]")).toHaveCount(0);
});

test("has a title, a description and a picture for a link's preview", async ({
  page,
  request,
}) => {
  await page.goto("/welcome");
  const content = (selector: string) =>
    page.locator(selector).getAttribute("content");
  expect(await content('meta[name="description"]')).toContain("Import");
  expect(await content('meta[property="og:title"]')).toContain("sortpile");
  const image = await request.get(
    (await content('meta[property="og:image"]')) ?? "",
  );
  expect(image.headers()["content-type"]).toBe("image/png");
});

for (const [name, port] of [
  ["the app's tab", BUILT_PORT],
  // Nobody is signed in there, so its files must be open (SPEC §12.7).
  ["the landing page's tab, signed out,", GATED_PORT],
] as const)
  test(`${name} has the logo`, async ({ page, request }) => {
    await page.goto(`http://127.0.0.1:${port}/`);
    const icons = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((links) =>
        links.map((link) => (link as HTMLLinkElement).href),
      );
    expect(icons).toHaveLength(3);
    for (const icon of icons) {
      const answer = await request.get(icon);
      expect(new URL(answer.url()).pathname).toMatch(/^\/assets\//);
      expect(answer.headers()["content-type"]).toMatch(/^image\/(png|svg)/);
      // It draws: an SVG with a mistake in it is still served, but shows nothing.
      const width = await page.evaluate(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode().catch(() => undefined);
        return image.naturalWidth;
      }, icon);
      expect(width).toBeGreaterThan(0);
    }
  });

test("fits a phone's width", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/welcome#too-many-attempts");
  await page.getByText("I have a password").click();
  await expect(page.getByLabel("Password")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(PHONE.width);
});

test("About links to it, beside the app at /, and to GitHub", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "About" }).click();
  await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/cristan2/sortpile",
  );
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "What sortpile is" }).click();
  await expect(steamButton(await opened)).toBeVisible();
});
