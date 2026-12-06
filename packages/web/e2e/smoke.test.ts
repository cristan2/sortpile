import { expect, test } from "@playwright/test";

test("the page says sortpile", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "sortpile" })).toBeVisible();
});
