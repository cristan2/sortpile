import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/** The "Add pile" dialog (SPEC §4.1, §7.2): its Sources, what it says of each, and the options each has. */

const dialog = (page: Page) => page.getByRole("dialog");
const source = (page: Page) =>
  dialog(page).getByRole("combobox", { name: "Source", exact: true });
const nameField = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "Name", exact: true });
const option = (page: Page, name: string) =>
  dialog(page).getByRole(name === "Type" ? "combobox" : "checkbox", {
    name,
    exact: true,
  });
const OPTIONS = [
  "Type",
  "Use shared metadata",
  "Include prices",
  "Refresh automatically",
];

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Reading");
  await page.getByRole("button", { name: "+ Add pile…" }).click();
});

test("starts on an empty Pile, which asks only for a name", async ({
  page,
}) => {
  await expect(source(page)).toHaveValue("none");
  await expect(source(page)).toHaveAccessibleDescription(/^Starts empty\./);
  await expect(nameField(page)).toBeFocused();
  for (const name of OPTIONS) await expect(option(page, name)).toHaveCount(0);
});

test("each Source says what it brings and how it refreshes, and shows the options it has", async ({
  page,
}) => {
  const FETCHED = /or by itself if you turn that on below/;
  const UPLOADED = /only when you upload a newer/;
  for (const [kind, refreshes, shown] of [
    ["steam-wishlist", FETCHED, OPTIONS.slice(1)],
    ["gog-library", FETCHED, OPTIONS.slice(1)],
    ["letterboxd-zip", UPLOADED, ["Use shared metadata"]],
    ["imdb-csv", UPLOADED, ["Use shared metadata"]],
    ["goodreads-csv", UPLOADED, ["Use shared metadata"]],
    [
      "openlibrary-shelf",
      FETCHED,
      ["Use shared metadata", "Refresh automatically"],
    ],
    ["text-file", UPLOADED, OPTIONS.slice(0, 3)],
  ] as const) {
    await source(page).selectOption(kind);
    await expect(source(page)).toHaveAccessibleDescription(refreshes);
    for (const name of OPTIONS)
      await expect(option(page, name), `${kind}: ${name}`).toHaveCount(
        shown.includes(name) ? 1 : 0,
      );
  }
});

test("a typed name stays when a Source is chosen, and a suggested one follows it", async ({
  page,
}) => {
  await source(page).selectOption("gog-library");
  await expect(nameField(page)).toHaveValue(/GOG library/);
  await source(page).selectOption("steam-wishlist");
  await expect(nameField(page)).toHaveValue(/Steam wishlist/);
  await nameField(page).fill("To play");
  await source(page).selectOption("gog-wishlist");
  await expect(nameField(page)).toHaveValue("To play");

  // Not the next time.
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  await expect(nameField(page)).toHaveValue("");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("the longest Source fits the width, and its buttons can be reached", async ({
    page,
  }) => {
    await source(page).selectOption("steam-library");
    expect(
      await dialog(page).evaluate(
        (node) => node.scrollWidth - node.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    const add = dialog(page).getByRole("button", { name: "Add pile" });
    await add.scrollIntoViewIfNeeded();
    await expect(add).toBeInViewport({ ratio: 1 });
  });
});
