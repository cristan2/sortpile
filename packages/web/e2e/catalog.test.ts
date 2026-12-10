import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of F4: import options and catalog entries (SPEC §5.5), with `/api/catalog/match`,
 * `/api/previews` and the images mocked. Each test starts with a Board with the List "Next".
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
  await page.getByRole("button", { name: "+ Add source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "mixed",
  );
  const shared = dialog.getByRole("checkbox", {
    name: "Use shared metadata (TMDB for films)",
  });
  await expect(shared).not.toBeChecked();
  await dialog.getByRole("textbox", { name: "Rows" }).fill(lines.join("\n"));
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("film");
  await shared.setChecked(useSharedMetadata);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
}

let requests: Requests;

test.beforeEach(async ({ page }) => {
  requests = await mockServer(page);
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Films");
  await name.press("Enter");
});

test("films in catalog mode show TMDB's title, poster and site once matched; one without a match keeps its URL face", async ({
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
  await expect(arrival.locator(".title")).toHaveAttribute(
    "title",
    "Arrival · TMDB · ★ 76",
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
    .getByRole("checkbox", { name: "Use shared metadata (TMDB for films)" })
    .check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page).first().locator(".title")).toHaveText(
    "boxd.it/arrival",
  );
});

test("About shows TMDB's logo and notice", async ({ page }) => {
  await page.getByRole("button", { name: "Boards", exact: true }).click();
  await page.getByRole("button", { name: "About" }).click();
  const about = page.getByRole("dialog", { name: "About sortpile" });
  await expect(about.getByRole("img", { name: "TMDB" })).toBeVisible();
  await expect(about).toContainText(
    "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  );
});
