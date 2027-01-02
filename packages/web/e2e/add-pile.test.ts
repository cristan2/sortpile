import { expect, test, type Page } from "@playwright/test";
import { apply, emptyState, sequentialIds, toBackup } from "@sortpile/core";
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

test("starts on an empty Pile, which needs only a name", async ({ page }) => {
  await expect(source(page)).toHaveValue("none");
  await expect(source(page)).toHaveAccessibleDescription(/^Starts empty\./);
  await expect(nameField(page)).toBeFocused();
  for (const [i, name] of OPTIONS.entries())
    await expect(option(page, name)).toHaveCount(i < 2 ? 1 : 0);
  await expect(option(page, "Type")).toHaveValue("mixed");
  await expect(option(page, "Use shared metadata")).not.toBeChecked();

  await nameField(page).fill("  ");
  await nameField(page).press("Enter");
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Give the Pile a name.",
  );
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
        (shown as readonly string[]).includes(name) ? 1 : 0,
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

test("a Source given another Type before shows it in its settings, until it is put right", async ({
  page,
}) => {
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  const { state } = apply(
    emptyState(),
    {
      kind: "addSource",
      source: {
        kind: "letterboxd-zip",
        name: "Watchlist",
        config: { username: "ana" },
        type: "game",
      },
      rows: [],
    },
    { newId: sequentialIds("u59"), now: () => Date.UTC(2026, 0, 1) },
  );
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "films.json",
    mimeType: "application/json",
    buffer: Buffer.from(toBackup(state)),
  });
  await dialog(page).getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog(page)).toHaveCount(0);

  await page.getByRole("button", { name: /^Watchlist/ }).click();
  const openSettings = async () => {
    await page.getByRole("button", { name: "Pile menu: Watchlist" }).click();
    await page.getByRole("button", { name: "Settings…" }).click();
  };
  await openSettings();
  await expect(option(page, "Type")).toHaveValue("game");
  await expect(option(page, "Type")).toHaveAccessibleDescription(
    /brings Items of the Type Film/,
  );
  await option(page, "Type").selectOption("film");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await openSettings();
  await expect(source(page)).toHaveValue("letterboxd-zip");
  await expect(option(page, "Type")).toHaveCount(0);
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
