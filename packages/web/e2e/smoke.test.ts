import { expect, test } from "@playwright/test";

test("a first run offers to create a board", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create your first board" }),
  ).toBeVisible();
});
