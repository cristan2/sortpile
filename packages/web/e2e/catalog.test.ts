import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of F4: import options and catalog entries (SPEC §5.5), and of F5: the Item editor's
 * overrides and "apply to all" (§5.5.3), with `/api/catalog/match`, `/api/previews` and the images
 * mocked. Each test starts with a Board "Films" and no List.
 */

const ARRIVAL = "https://boxd.it/arrival";
const TMDB_ARRIVAL = "https://www.themoviedb.org/movie/329865";
const POSTER = "https://image.tmdb.org/t/p/w342/arrival.jpg";
const SHAUN = "https://boxd.it/shaun";

/** A 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

interface Requests {
  catalog: unknown[][];
  previews: string[][];
}

/** Mocks the server: TMDB knows Arrival (2016) only. */
async function mockServer(page: Page): Promise<Requests> {
  const requests: Requests = { catalog: [], previews: [] };
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: { title?: string; year?: number }[];
    };
    requests.catalog.push(queries);
    const matches = queries.map((query) =>
      query.title === "Arrival" && query.year === 2016
        ? { catalog: "tmdb", id: "329865", url: TMDB_ARRIVAL }
        : null,
    );
    await route.fulfill({ json: { matches } });
  });
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    requests.previews.push(urls);
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        url === TMDB_ARRIVAL
          ? {
              title: "Arrival",
              site: "TMDB",
              imageUrl: POSTER,
              rating: 76,
              runtime: 116,
              fetchedAt: Date.now(),
            }
          : { error: "Unknown" },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
  await page.route(POSTER, (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  return requests;
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const rows = (page: Page) => panel(page).locator(".items > .item");

/** Adds a fake Source of films with the given import options. */
async function addFilms(
  page: Page,
  name: string,
  lines: readonly string[],
  useSharedMetadata: boolean,
): Promise<void> {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "mixed",
  );
  const shared = dialog.getByRole("checkbox", {
    name: "Use shared metadata (TMDB for films, IGDB for games, Open Library for books)",
  });
  await expect(shared).not.toBeChecked();
  await dialog.getByRole("textbox", { name: "Rows" }).fill(lines.join("\n"));
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("film");
  await shared.setChecked(useSharedMetadata);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Adds the List "Next" and drops the Pile row showing `title` onto it. */
async function placeOnNext(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const next = page.getByRole("region", { name: "Next", exact: true });
  await dragTo(
    page,
    rows(page).filter({ hasText: title }),
    next.getByRole("textbox"),
  );
  await expect(cardTitle(page)).toHaveText(title);
}

const cardTitle = (page: Page) => page.locator(".cards > .card .title");

/** Opens the Card's editor, picks where its metadata comes from, and saves. */
async function metadataFrom(page: Page, choice: string): Promise<void> {
  await page.locator(".cards > .card").dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  await editor.getByRole("radio", { name: choice }).check();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);
}

let requests: Requests;

test.beforeEach(async ({ page }) => {
  requests = await mockServer(page);
  await page.goto("/");
  await startOnBoard(page, "Films");
});

test("films in catalog mode show TMDB's title, poster and rating once matched, labelled with the site their title opens; one without a match keeps its URL face", async ({
  page,
}) => {
  await addFilms(
    page,
    "Watchlist",
    [`${ARRIVAL} | Arrival | 2016`, `${SHAUN} | Shaun of the Dead | 2004`],
    true,
  );

  const arrival = rows(page).first();
  await expect(arrival.locator(".title")).toHaveText("Arrival");
  await expect(arrival).toHaveAttribute(
    "title",
    "Arrival · Letterboxd · ★\u00a076 · 1 h 56 min",
  );
  await expect(arrival.locator("img")).toHaveAttribute("src", POSTER);
  await expect(rows(page).nth(1).locator(".title")).toHaveText("boxd.it/shaun");

  expect(requests.catalog).toEqual([
    [
      { title: "Arrival", year: 2016 },
      { title: "Shaun of the Dead", year: 2004 },
    ],
  ]);
  // Letterboxd pages are never fetched (ADR 0004): only the TMDB page is.
  expect(requests.previews).toEqual([[TMDB_ARRIVAL]]);

  // The entry is kept with the Item, and a reload asks nothing again.
  await page.reload();
  await expect(rows(page).first().locator(".title")).toHaveText("Arrival");
  expect(requests.catalog).toHaveLength(2);
  expect(requests.catalog[1]).toEqual([
    { title: "Shaun of the Dead", year: 2004 },
  ]);

  // Its Card names Letterboxd too, the site its title opens (§7.3).
  await placeOnNext(page, "Arrival");
  const card = page.locator(".cards > .card");
  await expect(card.locator(".facts")).toHaveText(
    "Letterboxd · ★ 76 · 1 h 56 min",
  );
  await expect(card.locator(".image")).toHaveAttribute(
    "style",
    new RegExp(POSTER.replaceAll(/[./]/g, "\\$&")),
  );
  await expect(card.getByRole("link", { name: "Arrival" })).toHaveAttribute(
    "href",
    ARRIVAL,
  );
});

test("a film Source without shared metadata keeps its Target URL's face", async ({
  page,
}) => {
  await addFilms(page, "Diary", [`${ARRIVAL} | Arrival | 2016`], false);
  await expect.poll(() => requests.catalog).toHaveLength(1);
  await expect(rows(page).first().locator(".title")).toHaveText(
    "boxd.it/arrival",
  );
  expect(requests.previews).toEqual([]);

  // Turning it on in the settings changes only Items added later.
  await page.getByRole("button", { name: "Pile menu: Diary" }).click();
  await page.getByRole("button", { name: "Settings…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await dialog
    .getByRole("checkbox", {
      name: "Use shared metadata (TMDB for films, IGDB for games, Open Library for books)",
    })
    .check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page).first().locator(".title")).toHaveText(
    "boxd.it/arrival",
  );
});

test("the Item editor switches a film from TMDB to its own page and back, and undo puts its Card back", async ({
  page,
}) => {
  await addFilms(page, "Diary", [`${ARRIVAL} | Arrival | 2016`], false);
  await expect.poll(() => requests.catalog).toHaveLength(1);
  await placeOnNext(page, "boxd.it/arrival");

  await page.locator(".cards > .card").dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  await expect(editor.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await expect(
    editor.getByRole("radio", { name: "Its own page" }),
  ).toBeChecked();
  await expect(editor.getByRole("radio", { name: "TMDB" })).toBeEnabled();
  await editor.getByRole("button", { name: "Cancel" }).click();

  await metadataFrom(page, "TMDB");
  await expect(cardTitle(page)).toHaveText("Arrival");
  expect(requests.previews).toEqual([[TMDB_ARRIVAL]]);

  await metadataFrom(page, "Its own page");
  await expect(cardTitle(page)).toHaveText("boxd.it/arrival");

  // Undo brings back the TMDB preview with the mode, without asking again.
  await page.keyboard.press("Control+z");
  await expect(cardTitle(page)).toHaveText("Arrival");
  expect(requests.previews).toEqual([[TMDB_ARRIVAL]]);

  // Choosing TMDB again in the editor fetches its preview again.
  await metadataFrom(page, "Its own page");
  await expect(cardTitle(page)).toHaveText("boxd.it/arrival");
  await metadataFrom(page, "TMDB");
  await expect(cardTitle(page)).toHaveText("Arrival");
  expect(requests.previews).toEqual([[TMDB_ARRIVAL], [TMDB_ARRIVAL]]);
});

test("a Type whose Catalog isn't the entry's turns the TMDB choice off, with the reason", async ({
  page,
}) => {
  await addFilms(page, "Watchlist", [`${ARRIVAL} | Arrival | 2016`], true);
  await expect(rows(page).first().locator(".title")).toHaveText("Arrival");
  await placeOnNext(page, "Arrival");

  await page.locator(".cards > .card").dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  await editor.getByRole("combobox", { name: "Type" }).selectOption("product");
  await expect(editor.getByRole("radio", { name: "TMDB" })).toBeDisabled();
  await expect(
    editor.getByRole("radio", { name: "Its own page" }),
  ).toBeChecked();
  await expect(
    editor.getByRole("group", { name: "Metadata from" }),
  ).toHaveAccessibleDescription(
    "Its catalog entry is from TMDB, which isn't the Catalog of its Type.",
  );
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);
  await expect(cardTitle(page)).toHaveText("boxd.it/arrival");
});

test("the TMDB choice is disabled, with the reason, for a film with no catalog entry", async ({
  page,
}) => {
  await addFilms(page, "Diary", [`${SHAUN} | Shaun of the Dead | 2004`], false);
  await expect.poll(() => requests.catalog).toHaveLength(1);
  await placeOnNext(page, "boxd.it/shaun");
  await page.locator(".cards > .card").dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  const tmdb = editor.getByRole("radio", { name: "TMDB" });
  await expect(tmdb).toBeDisabled();
  await expect(
    editor.getByRole("group", { name: "Metadata from" }),
  ).toHaveAccessibleDescription("This Item has no catalog entry.");
});

test("Save and apply to all Items replaces the Items' overrides, in one undoable step", async ({
  page,
}) => {
  await addFilms(page, "Watchlist", [`${ARRIVAL} | Arrival | 2016`], true);
  await expect(rows(page).first().locator(".title")).toHaveText("Arrival");
  await placeOnNext(page, "Arrival");
  await metadataFrom(page, "Its own page");
  await expect(cardTitle(page)).toHaveText("boxd.it/arrival");

  await page.getByRole("button", { name: "Pile menu: Watchlist" }).click();
  await expect(
    page.getByRole("button", { name: "Apply import options to all Items…" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Settings…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "Save keeps the Items already in this Pile",
  );
  await dialog
    .getByRole("button", { name: "Save and apply to all Items" })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(cardTitle(page)).toHaveText("Arrival");

  await page.keyboard.press("Control+z");
  await expect(cardTitle(page)).toHaveText("boxd.it/arrival");
});

test("About shows TMDB's logo and notice", async ({ page }) => {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "About" }).click();
  const about = page.getByRole("dialog", { name: "About sortpile" });
  await expect(about.getByRole("img", { name: "TMDB" })).toBeVisible();
  await expect(about).toContainText(
    "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  );
});

test("a new Pile shows a progress bar and its count while its answers are held back, and loses them when they come", async ({
  page,
}) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // Registered after the mock's, so it answers first: it waits, then hands the request on.
  await page.route("**/api/catalog/match", async (route) => {
    await held;
    await route.fallback();
  });
  await addFilms(
    page,
    "Watchlist",
    [`${ARRIVAL} | Arrival | 2016`, `${SHAUN} | Shaun of the Dead | 2004`],
    true,
  );
  const bar = panel(page).getByRole("progressbar", {
    name: "Loading Watchlist",
  });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("max", "2");
  await expect(bar).toHaveJSProperty("value", 0);
  await expect(panel(page).getByText("Loading 0 of 2")).toBeVisible();
  release();
  await expect(bar).toHaveCount(0);
  await expect(panel(page).getByText(/Loading \d+ of/)).toHaveCount(0);
  // A Pile with nothing to load never shows a bar.
  await expect(panel(page).getByRole("progressbar")).toHaveCount(0);
});
