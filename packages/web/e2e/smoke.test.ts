import { expect, test } from "@playwright/test";
import { STARTER_BOARD_NAME } from "../src/names.ts";

test("a first run opens on the starter Board", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    STARTER_BOARD_NAME,
  );
});
