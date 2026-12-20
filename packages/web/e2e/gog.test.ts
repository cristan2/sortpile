import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of G5: adding a GOG wishlist and a GOG library (SPEC §6). The server's `/api/gog/*` answers
 * are routed in the page, shaped as the server gives them from G1's recorded answers
 * (`packages/server/test/fixtures/gog/`), so no test calls GOG or needs the server. The profile is G1's
 * placeholder.
 */

const USER = "gog-test-user";

/** The recorded wishlist's first games. */
const WISHLIST = [
  {
    productId: "1092710223",
    slug: "blade_of_darkness",
    title: "Blade of Darkness",
  },
  { productId: "2084944775", slug: "hexplore", title: "Hexplore" },
];

/** The recorded library's games: LIMBO's page is gone, two Quest for Glory games share a pack's page. */
const LIBRARY = [
  { productId: "1724299977", slug: "limbo", title: "LIMBO" },
  {
    productId: "1207661313",
    slug: "quest_for_glory",
    title: "Quest for Glory (includes VGA Remake)",
  },
  {
    productId: "1207661323",
    slug: "quest_for_glory",
    title: "Quest for Glory 2",
  },
];

interface Requests {
  catalog: unknown[];
  previews: string[];
  users: string[];
}

async function mockServer(
  page: Page,
  wishlist: object = { items: WISHLIST },
): Promise<Requests> {
  const requests: Requests = { catalog: [], previews: [], users: [] };
  await page.route("**/api/gog/wishlist?*", (route) => {
    requests.users.push(
      new URL(route.request().url()).searchParams.get("user") ?? "",
    );
    return route.fulfill({ json: wishlist });
  });
  await page.route("**/api/gog/library?*", (route) =>
    route.fulfill({ json: { items: LIBRARY } }),
  );
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: unknown[];
    };
    requests.catalog.push(...queries);
    await route.fulfill({ json: { matches: queries.map(() => null) } });
  });
  // Every GOG page is gone, as a delisted game's: the rows' own titles show.
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    requests.previews.push(...urls);
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        { error: "GOG has no store page for this game any more." },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
  return requests;
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
const rows = (page: Page) => panel(page).locator(".items > .item");

async function start(page: Page): Promise<void> {
  await page.goto("/");
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Games");
  await name.press("Enter");
}

async function addSource(page: Page, kind: string, profile: string) {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption(kind);
  await dialog.getByRole("textbox", { name: "GOG profile" }).fill(profile);
  return dialog;
}

test("a GOG wishlist becomes a Pile of its games, named after the profile, with their titles", async ({
  page,
}) => {
  const requests = await mockServer(page);
  await start(page);
  const dialog = await addSource(
    page,
    "gog-wishlist",
    `https://www.gog.com/u/${USER}`,
  );
  // Prices on for a wishlist, as for Steam's (§5.7.5).
  await expect(
    dialog.getByRole("checkbox", { name: /Include prices/ }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  expect(requests.users).toEqual([USER]);
  await expect(pileHeader(page, `GOG wishlist: ${USER}`)).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText("Blade of Darkness");
  await expect(rows(page).nth(1)).toContainText("Hexplore");
  // Each game asks its catalog entry with its product id, and its page is asked for its preview.
  await expect
    .poll(() => requests.catalog)
    .toEqual(
      expect.arrayContaining([
        { gogProductId: "1092710223" },
        { gogProductId: "2084944775" },
      ]),
    );
  await expect
    .poll(() => requests.previews)
    .toContain("https://www.gog.com/en/game/hexplore");
});

test("a GOG library keeps the games of one pack apart, and never asks for their previews", async ({
  page,
}) => {
  const requests = await mockServer(page);
  await start(page);
  const dialog = await addSource(page, "gog-library", USER);
  await expect(
    dialog.getByRole("checkbox", { name: /Include prices/ }),
  ).not.toBeChecked();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(1)).toContainText("Quest for Glory (includes");
  await expect(rows(page).nth(2)).toContainText("Quest for Glory 2");
  await expect
    .poll(() => requests.previews)
    .toContain("https://www.gog.com/en/game/limbo");
  // LIMBO's page is gone: its row's title stays.
  await expect(rows(page).nth(0)).toContainText("LIMBO");
  expect(requests.previews.some((url) => url.includes("quest_for_glory"))).toBe(
    false,
  );
});

test("a wishlist GOG gave only the first page of still comes, saying so on its Pile", async ({
  page,
}) => {
  await mockServer(page, { items: WISHLIST, total: 156 });
  await start(page);
  const dialog = await addSource(page, "gog-wishlist", USER);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);
  await expect(panel(page).getByRole("alert")).toContainText(
    "GOG returned only 2 of 156 games on this wishlist.",
  );
});

test("an unknown profile keeps the dialog open with the server's reason", async ({
  page,
}) => {
  await page.route("**/api/gog/library?*", (route) =>
    route.fulfill({
      status: 404,
      json: { error: 'GOG has no public profile called "nobody".' },
    }),
  );
  await start(page);
  const dialog = await addSource(page, "gog-library", "nobody");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    'GOG has no public profile called "nobody".',
  );
});
