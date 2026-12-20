import { expect, test } from "@playwright/test";
import { GATED_PORT } from "./ports.ts";
import { PASSWORD } from "./sign-in.ts";

/** Signing in on the real server, with the password as its only way in (SPEC §7.10, §12.7). */

const ORIGIN = `http://127.0.0.1:${GATED_PORT}`;
test.use({ baseURL: ORIGIN });

test("the password opens the app, and signing out keeps the Boards", async ({
  page,
}) => {
  await page.goto("/");
  const boards = page.getByRole("button", { name: "Boards", exact: true });
  const password = page.getByLabel("Password");
  await expect(password).toBeVisible();
  await expect(boards).toHaveCount(0);

  await password.fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/#wrong-password");
  await expect(page.getByText("That isn’t the password")).toBeVisible();
  await expect(password).toBeFocused();

  await password.fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(boards).toBeVisible();
  await expect(page).toHaveURL("/");
  await page.reload();
  await expect(boards).toBeVisible();
  const session = await page.request.get("/api/session");
  expect(await session.json()).toEqual({ access: "password" });

  await page.getByRole("textbox", { name: "Board name" }).fill("Kept");
  await page.getByRole("textbox", { name: "Board name" }).press("Enter");
  await boards.click();
  await expect(page.getByText("Signed in with the password")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/welcome");
  await page.goto("/");
  await expect(password).toBeVisible();
  expect((await page.request.get("/api/session")).status()).toBe(401);

  // Signing in again shows the same Boards: they never left this browser.
  await password.fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await boards.click();
  await expect(
    page
      .getByRole("listitem")
      .getByRole("button", { name: "Kept", exact: true }),
  ).toBeVisible();
});

test("the landing page says nothing of Steam sign-in while it is off", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("I have a password")).toBeVisible();
  await expect(page.getByText(/through Steam|Steam ID|Valve/)).toHaveCount(0);
  await expect(page.locator('a[href^="/auth"]')).toHaveCount(0);
  const picture = page.locator('meta[property="og:image"]');
  await expect(picture).toHaveAttribute(
    "content",
    new RegExp(`^${ORIGIN}/assets/`),
  );
});
