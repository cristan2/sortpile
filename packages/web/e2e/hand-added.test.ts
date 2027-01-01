import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of I13, I15 and K2: hand-added links take their Type from the domain, films take a Price, and a bare
 * Letterboxd or Goodreads link says why (SPEC §5.5.1, §5.7.4, §7.3), with `/api/previews` mocked to know nothing.
 */

test.use({ locale: "en-US" });

const LETTERBOXD = "https://letterboxd.com/film/heat-1995/";
const STEAM = "https://store.steampowered.com/app/620/";
const OTHER = "https://store.example/plain";

/** A hand-added film link the mocked Catalog knows, by its query, and the TMDB page its preview comes from. */
const KNOWN = {
  imdb: "https://www.imdb.com/title/tt0113277/",
  letterboxd: "https://letterboxd.com/film/heat/",
  short: "https://boxd.it/2bg8",
  review: "https://letterboxd.com/cristan/film/heat/",
  rewatch: "https://letterboxd.com/cristan/film/heat/1/",
};
/** An IMDb link of a TV series, which the mocked Catalog has no film for. */
const SERIES = "https://www.imdb.com/title/tt0052520/";
const TMDB_HEAT = "https://www.themoviedb.org/movie/949";
/** A Goodreads link the mocked Catalog knows, the Open Library page its preview comes from, and an unknown one. */
const GOODREADS = "https://www.goodreads.com/book/show/104.Dune";
const OPEN_LIBRARY_DUNE = "https://openlibrary.org/works/OL893414W";
const UNKNOWN_GOODREADS = "https://www.goodreads.com/book/show/999.Unknown";

async function mockServer(page: Page): Promise<void> {
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: Record<string, unknown>[];
    };
    const matches = queries.map((query) =>
      query["imdbId"] === "tt0113277" ||
      query["letterboxdSlug"] === "heat" ||
      query["boxdCode"] === "2bg8"
        ? { catalog: "tmdb", id: "949", url: TMDB_HEAT }
        : query["goodreadsId"] === "104"
          ? { catalog: "openlibrary", id: "OL893414W", url: OPEN_LIBRARY_DUNE }
          : null,
    );
    await route.fulfill({ json: { matches } });
  });
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        url === TMDB_HEAT
          ? {
              title: "Heat",
              site: "TMDB",
              rating: 79,
              runtime: 170,
              fetchedAt: Date.now(),
            }
          : url === OPEN_LIBRARY_DUNE
            ? {
                title: "Dune",
                site: "Open Library",
                authors: ["Frank Herbert"],
                releaseDate: "1965",
                rating: 87,
                fetchedAt: Date.now(),
              }
            : { error: "Unknown" },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
}

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });

async function addCard(page: Page, url: string): Promise<void> {
  await addBox(page).fill(url);
  await addBox(page).press("Enter");
  await addBox(page).blur();
}

test.beforeEach(async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  await startOnBoard(page, "Films");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
});

test("a hand-added Letterboxd link is a film whose editor offers a Manual price, and a warning chip", async ({
  page,
}) => {
  await addCard(page, LETTERBOXD);
  const chip = card(page, "letterboxd.com").getByRole("img", {
    name: /Letterboxd page can't be read/,
  });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute(
    "title",
    "Letterboxd pages can't be read, so this film is looked up on Wikidata, which doesn't know this link. Paste the film's IMDb or TMDB link instead, or set a manual preview.",
  );
  await card(page, "letterboxd.com").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "film",
  );
  await expect(dialog.getByText("Manual price", { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(/Letterboxd pages can't be read/),
  ).toBeVisible();
});

for (const [site, url] of Object.entries(KNOWN))
  test(`a hand-added film link (${site}) shows TMDB's title, rating and runtime, and opens its own page`, async ({
    page,
  }) => {
    await addCard(page, url);
    const heat = card(page, "Heat");
    await expect(heat.locator(".facts")).toContainText("★ 79 · 2 h 50 min");
    await expect(heat.getByRole("link")).toHaveAttribute("href", url);
    await expect(heat.getByRole("img", { name: /can't be read/ })).toHaveCount(
      0,
    );
    await heat.locator(".details").dblclick();
    await expect(
      page.getByRole("dialog").getByRole("radio", { name: "TMDB" }),
    ).toBeChecked();
  });

test("a hand-added Goodreads link is a book with Open Library's title, author, year and rating, and opens its own page", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/previews"))
      asked.push(request.postData() ?? "");
  });
  await addCard(page, GOODREADS);
  const dune = card(page, "Dune");
  await expect(dune.locator(".facts")).toHaveText(
    "Goodreads · Frank Herbert · 1965 · ★ 87",
  );
  await expect(dune.getByRole("link")).toHaveAttribute("href", GOODREADS);
  await dune.locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "book",
  );
  await expect(
    dialog.getByRole("radio", { name: "Open Library" }),
  ).toBeChecked();
  expect(asked.join()).not.toContain("goodreads");
});

test("a Goodreads link Open Library doesn't know shows a warning chip", async ({
  page,
}) => {
  await addCard(page, UNKNOWN_GOODREADS);
  const chip = card(page, "goodreads.com").getByRole("img", {
    name: /Goodreads page can't be read/,
  });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("title", /Open Library/);

  // On its Pile row, the ✕ that shows on hover is beside the chip, not over it.
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const row = page.locator(".items > .item").filter({ hasText: "goodreads" });
  const rowChip = row.getByRole("img", {
    name: /Goodreads page can't be read/,
  });
  await rowChip.hover();
  const chipBox = await rowChip.boundingBox();
  const deleteBox = await row
    .getByRole("button", { name: "Delete item" })
    .boundingBox();
  if (chipBox === null || deleteBox === null) throw new Error("Not visible.");
  expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(deleteBox.x);
});

/** Holds `/api/catalog/match` answers until `release` is called, then hands them on to the mock. */
async function holdCatalog(page: Page): Promise<() => void> {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // Registered after the mock's, so it answers first.
  await page.route("**/api/catalog/match", async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}

test('a Letterboxd link says "Fetching preview…" while its lookup waits, then its film, never the warning', async ({
  page,
}) => {
  const release = await holdCatalog(page);
  await addCard(page, KNOWN.letterboxd);
  const waiting = card(page, "letterboxd.com");
  await expect(waiting.getByText("Fetching preview…")).toBeVisible();
  await expect(waiting.getByRole("img", { name: /can't be read/ })).toHaveCount(
    0,
  );
  await waiting.locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Fetching preview…")).toBeVisible();
  await expect(dialog.getByText(/Letterboxd pages can't be read/)).toHaveCount(
    0,
  );
  release();
  await expect(dialog.getByText("Fetching preview…")).toHaveCount(0);
  await expect(dialog.getByText(/Letterboxd pages can't be read/)).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(card(page, "Heat").locator(".facts")).toContainText("★ 79");
  await expect(page.getByText("Fetching preview…")).toHaveCount(0);
});

test('a Letterboxd link Wikidata doesn\'t know says "Fetching preview…" and then shows the warning', async ({
  page,
}) => {
  const release = await holdCatalog(page);
  await addCard(page, LETTERBOXD);
  const bare = card(page, "letterboxd.com");
  await expect(bare.getByText("Fetching preview…")).toBeVisible();
  await expect(bare.getByRole("img", { name: /can't be read/ })).toHaveCount(0);
  release();
  await expect(bare.getByText("Fetching preview…")).toHaveCount(0);
  await expect(
    bare.getByRole("img", { name: /Letterboxd page can't be read/ }),
  ).toBeVisible();
});

test("an IMDb link of a TV series says why it has no preview, and its page isn't asked for", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/previews"))
      asked.push(request.postData() ?? "");
  });
  await addCard(page, SERIES);
  const bare = card(page, "imdb.com");
  const chip = bare.getByRole("img", { name: /IMDb page can't be read/ });
  await expect(chip).toHaveAttribute(
    "title",
    "IMDb pages can't be read, so this title is looked up on TMDB, which has no film for this link. It may be a TV series or an episode. Paste the title's TMDB link instead, or set a manual preview.",
  );
  await addCard(page, OTHER);
  await expect
    .poll(() => asked.some((urls) => urls.includes(OTHER)))
    .toBe(true);
  expect(asked.filter((urls) => urls.includes("imdb"))).toEqual([]);
});

test("editing the Target URL to a film link and away from it changes where the metadata comes from", async ({
  page,
}) => {
  await addCard(page, OTHER);
  await card(page, "store.example").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Target URL" }).fill(KNOWN.imdb);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "Heat").locator(".facts")).toContainText("★ 79");

  await card(page, "Heat").locator(".details").dblclick();
  await dialog.getByRole("textbox", { name: "Target URL" }).fill(OTHER);
  await dialog.getByRole("button", { name: "Save" }).click();
  await card(page, "store.example").locator(".details").dblclick();
  await expect(
    dialog.getByRole("radio", { name: "Its own page" }),
  ).toBeChecked();
});

test("a hand-added Steam link is a game", async ({ page }) => {
  await addCard(page, STEAM);
  await card(page, "steampowered").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "game",
  );
  await expect(dialog.getByText("Manual price", { exact: true })).toBeVisible();
});

test("a stored Manual price stays and shows when the Item becomes a film", async ({
  page,
}) => {
  await addCard(page, OTHER);
  await card(page, "store.example").locator(".details").dblclick();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill("10");
  await dialog.getByRole("combobox", { name: "Currency" }).selectOption("EUR");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "store.example").locator(".price")).toHaveCount(1);

  await card(page, "store.example").locator(".details").dblclick();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("film");
  await expect(dialog.getByText("Manual price", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(card(page, "store.example").locator(".price")).toHaveCount(1);

  await card(page, "store.example").locator(".details").dblclick();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Price" })).toHaveValue(
    "10.00",
  );
});

test("film links in a text file show their film, with shared metadata off", async ({
  page,
}) => {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("text-file");
  await dialog.getByLabel("one link or title per line").setInputFiles({
    name: "films.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(`${KNOWN.imdb}\n${KNOWN.letterboxd}\nRonin\n`),
  });
  await expect(
    dialog.getByRole("checkbox", { name: "Use shared metadata" }),
  ).not.toBeChecked();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(
    page
      .getByRole("complementary", { name: "Piles" })
      .locator(".items > .item .title"),
  ).toHaveText(["Heat", "Heat", "Ronin"]);
});
