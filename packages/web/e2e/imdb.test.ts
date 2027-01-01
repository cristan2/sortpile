import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of M5: Sources from IMDb's CSV exports (SPEC §6 `imdb-csv`), with TMDB's answers mocked, and their
 * refresh by a newer export (§4.4).
 */

const fixture = (name: string) =>
  readFileSync(
    new URL(`../test/fixtures/imdb/${name}.csv`, import.meta.url),
    "utf8",
  );
const LIST = fixture("list");
const RATINGS = fixture("ratings");
/** The TMDB pages of the films the mocked Catalog knows, by IMDb id: not the TV series, nor the TV movie. */
const TMDB: Readonly<Record<string, { id: string; title: string }>> = {
  tt0113277: { id: "949", title: "Heat" },
  tt0122690: { id: "8195", title: "Ronin" },
};
const tmdbUrl = (id: string) => `https://www.themoviedb.org/movie/${id}`;

/** A file named as IMDb names them: with random characters, which say nothing about it. */
const csv = (text: string) => ({
  name: "5d1f7c1e-secret.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(text),
});

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pile = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });
const rows = (page: Page) => panel(page).locator(".items > .item");
const rowTitles = (page: Page) => rows(page).locator(".title");

async function openDialog(page: Page) {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("imdb-csv");
  return dialog;
}

async function addExport(page: Page, text: string) {
  const dialog = await openDialog(page);
  await dialog.getByLabel("IMDb export CSV").setInputFiles(csv(text));
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
}

async function refreshFrom(page: Page, name: string, text: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Pile menu: ${name}` }).click();
  await page
    .getByRole("button", { name: "Refresh from an IMDb export…" })
    .click();
  await (await chooser).setFiles(csv(text));
}

/** The bodies of the requests to the server, with their URLs. */
let sent: string[];

test.beforeEach(async ({ page }) => {
  sent = [];
  page.on("request", (request) =>
    sent.push(`${request.url()} ${request.postData() ?? ""}`),
  );
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: { imdbId?: string }[];
    };
    const matches = queries.map(({ imdbId }) => {
      const film = TMDB[imdbId ?? ""];
      return film === undefined
        ? null
        : { catalog: "tmdb", id: film.id, url: tmdbUrl(film.id) };
    });
    await route.fulfill({ json: { matches } });
  });
  await page.route("**/api/previews", (route) =>
    route.fulfill({
      json: {
        previews: Object.fromEntries(
          Object.values(TMDB).map(({ id, title }) => [
            tmdbUrl(id),
            {
              title,
              site: "TMDB",
              rating: 79,
              runtime: 120,
              fetchedAt: Date.now(),
            },
          ]),
        ),
      },
    }),
  );
  await page.goto("/");
  await startOnBoard(page, "Films");
});

test("adds a list with previews for its films and titles for the rest, and sends no more than ids", async ({
  page,
}) => {
  const dialog = await openDialog(page);
  await expect(dialog).toContainText("On imdb.com");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await expect(
    dialog.getByRole("checkbox", { name: "Use shared metadata" }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: "Include prices" }),
  ).toHaveCount(0);
  await dialog.getByLabel("IMDb export CSV").setInputFiles(csv(LIST));
  await expect(dialog.getByRole("status")).toContainText(
    "This is an IMDb list or watchlist.",
  );
  await expect(dialog.getByRole("status")).toContainText(
    "4 Items in this file",
  );
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
    "IMDb list",
  );
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);

  // The films have TMDB's title and rating; the TV series and the TV movie have their row's title, unwarned.
  const titles = ["Heat", "The Twilight Zone (1959)", "Duel (1971)", "Ronin"];
  await expect(rowTitles(page)).toHaveText(titles);
  await expect(rows(page).first()).toHaveAttribute(
    "title",
    /IMDb · ★\s79 · 2 h$/,
  );
  const series = rows(page).nth(1);
  await expect(series).toHaveAttribute("title", /IMDb/);
  await expect(series.getByRole("img")).toHaveCount(0);

  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const next = page.getByRole("region", { name: "Next", exact: true });
  await dragTo(page, series, next.getByRole("textbox"));
  const card = page.locator(".cards > .card .title");
  await expect(card).toHaveText("The Twilight Zone (1959)");
  await page.reload();
  await expect(card).toHaveText("The Twilight Zone (1959)");
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await expect(rowTitles(page)).toHaveText(titles);

  expect(sent.some((request) => request.includes("tt0113277"))).toBe(true);
  expect(
    sent.filter((request) =>
      /imdb\.com|made-up|secret|Twilight|Duel/i.test(
        request.replace(/\/src\/\S*/g, ""),
      ),
    ),
  ).toEqual([]);
});

test("a newer export adds, reorders and removes Items, in one undo step", async ({
  page,
}) => {
  await addExport(page, LIST);
  const before = ["Heat", "The Twilight Zone (1959)", "Duel (1971)", "Ronin"];
  await expect(rowTitles(page)).toHaveText(before);
  const header = LIST.slice(0, LIST.indexOf("\n"));
  const row = (position: number, id: string, title: string) =>
    `${position},${id},2026-01-07,2026-01-07,,${title},${title},,TV Series,,,2001,,,,,,`;
  await refreshFrom(
    page,
    "IMDb list",
    [
      header,
      row(1, "tt0122690", "Ronin"),
      row(2, "tt9999999", "New One"),
      row(3, "tt0113277", "Heat"),
    ].join("\n"),
  );
  await expect(rowTitles(page)).toHaveText(["Ronin", "New One (2001)", "Heat"]);
  await expect(pile(page, "IMDb list").getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText(before);
});

test("tells the ratings from a list, and refuses each for the other's Pile", async ({
  page,
}) => {
  await addExport(page, LIST);
  const listTitles = [
    "Heat",
    "The Twilight Zone (1959)",
    "Duel (1971)",
    "Ronin",
  ];
  await expect(rowTitles(page)).toHaveText(listTitles);

  const dialog = await openDialog(page);
  const input = dialog.getByLabel("IMDb export CSV");
  const name = dialog.getByRole("textbox", { name: "Name" });
  await input.setInputFiles(csv(LIST));
  await expect(name).toHaveValue("IMDb list (2)");
  await input.setInputFiles(csv(RATINGS));
  await expect(name).toHaveValue("IMDb ratings");
  await expect(dialog.getByRole("status")).toContainText(
    "These are your IMDb ratings.",
  );
  await dialog.getByRole("button", { name: "Add source" }).click();
  const ratedTitles = ["Ronin", "The Twilight Zone (1959)", "Heat"];
  await expect(rowTitles(page)).toHaveText(ratedTitles);

  await refreshFrom(page, "IMDb ratings", LIST);
  await expect(pile(page, "IMDb ratings").getByRole("alert")).toContainText(
    "This file is an export of an IMDb list or watchlist, but this Pile holds your ratings.",
  );
  await expect(rowTitles(page)).toHaveText(ratedTitles);

  await pile(page, "IMDb list").locator("button.header").click();
  await refreshFrom(page, "IMDb list", RATINGS);
  await expect(pile(page, "IMDb list").getByRole("alert")).toContainText(
    "This file is an export of your IMDb ratings, but this Pile holds a list or a watchlist.",
  );
  await expect(rowTitles(page)).toHaveText(listTitles);
});

test("refuses another CSV file and an empty one, and keeps the Pile", async ({
  page,
}) => {
  const other = "Date,Name\n2026-01-01,Alpha\n";
  const message = "This file isn't an IMDb export of a list or of ratings.";
  const dialog = await openDialog(page);
  for (const text of [other, ""]) {
    await dialog.getByLabel("IMDb export CSV").setInputFiles(csv(text));
    await expect(dialog.getByRole("alert")).toContainText(message);
    await expect(
      dialog.getByRole("button", { name: "Add source" }),
    ).toBeDisabled();
  }
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await addExport(page, RATINGS);
  const titles = ["Ronin", "The Twilight Zone (1959)", "Heat"];
  await expect(rowTitles(page)).toHaveText(titles);
  for (const text of [other, ""]) {
    await refreshFrom(page, "IMDb ratings", text);
    await expect(pile(page, "IMDb ratings").getByRole("alert")).toContainText(
      message,
    );
    await expect(rowTitles(page)).toHaveText(titles);
  }
});
