import { expect, test, type Page, type Route } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of U25 (SPEC §5.8): completion times on Cards and Pile rows, fetched in the background, and
 * the Manual completion time. The server's answers are routed in the page, shaped as IGDB's recorded ones
 * (`packages/server/test/fixtures/igdb/`).
 */

const PORTAL = "https://store.steampowered.com/app/620/Portal_2/";
const CYBERPUNK = "https://www.gog.com/en/game/cyberpunk_2077";
/** A game IGDB has only `hastily` for. */
const HEARTS = "https://store.steampowered.com/app/394360/Hearts_of_Iron_IV/";

const IDS: Readonly<Record<string, string>> = {
  "620": "72",
  "394360": "15894",
  "2093619782": "1877",
};
const TIMES: Readonly<Record<string, object>> = {
  "72": { hastily: 16650, normally: 37309, completely: 97500, count: 37 },
  "15894": { hastily: 320400, count: 1 },
  "1877": { hastily: 118080, normally: 261770, completely: 465210, count: 22 },
};
const PREVIEWS: Readonly<Record<string, object>> = {
  [PORTAL]: {
    title: "Portal 2",
    site: "Steam",
    rating: 98,
    ratingLabel: "Overwhelmingly Positive",
  },
  [CYBERPUNK]: {
    title: "Cyberpunk 2077",
    site: "GOG.com",
    gogProductId: "2093619782",
  },
  [HEARTS]: { title: "Hearts of Iron IV", site: "Steam", rating: 90 },
};
const PORTAL_TIMES =
  "Time to complete, from 37 submissions to IGDB: 4½ h hastily, 10 h normally, 27 h completely";

/** Routes the server. `answerTimes` answers a request for completion times. Returns the game ids asked for. */
async function mockServer(
  page: Page,
  answerTimes: (route: Route, times: object[]) => Promise<void> = (
    route,
    times,
  ) => route.fulfill({ json: { times } }),
): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/api/previews", (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    return route.fulfill({
      json: {
        previews: Object.fromEntries(
          urls.map((url) => [
            url,
            {
              ...PREVIEWS[url],
              country: "RO",
              fetchedAt: Date.now(),
              providerTags: [],
            },
          ]),
        ),
      },
    });
  });
  await page.route("**/api/catalog/match", (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: { steamAppId?: string; gogProductId?: string }[];
    };
    return route.fulfill({
      json: {
        matches: queries.map((query) => {
          const id = IDS[query.steamAppId ?? query.gogProductId ?? ""];
          return id === undefined
            ? null
            : { catalog: "igdb", id, url: `https://www.igdb.com/games/g${id}` };
        }),
      },
    });
  });
  await page.route("**/api/catalog/completion-times", (route) => {
    const { gameIds } = route.request().postDataJSON() as {
      gameIds: string[];
    };
    asked.push(...gameIds);
    return answerTimes(
      route,
      gameIds.map((id) => TIMES[id] ?? { error: "Unknown" }),
    );
  });
  return asked;
}

async function open(page: Page): Promise<void> {
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
  await page.getByRole("checkbox", { name: "Show placed" }).check();
}

async function add(page: Page, ...lines: string[]): Promise<void> {
  const box = page.getByRole("textbox", { name: "Add card to Next" });
  await box.fill(lines.join("\n"));
  await box.press("Enter");
  await box.blur();
}

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const facts = (page: Page, text: string) => card(page, text).locator(".facts");
const rowTitle = (page: Page, text: string) =>
  page
    .getByRole("complementary", { name: "Piles" })
    .locator(".items > .item")
    .filter({ hasText: text })
    .locator(".title");

const editor = (page: Page) => page.getByRole("dialog", { name: "Edit card" });
async function edit(page: Page, text: string) {
  await card(page, text).locator(".details").dblclick();
  await expect(editor(page)).toBeVisible();
  return editor(page);
}

test("a Steam and a GOG game show their time on the Card and in the Pile row's tooltip; a game without one shows none and isn't asked about again", async ({
  page,
}) => {
  const asked = await mockServer(page);
  await open(page);
  await add(page, PORTAL, CYBERPUNK, HEARTS);

  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98 · 10 h");
  await expect(facts(page, "Portal 2")).toHaveAttribute(
    "title",
    `Overwhelmingly Positive\n${PORTAL_TIMES}`,
  );
  await expect(
    card(page, "Portal 2").getByRole("img", { name: PORTAL_TIMES }),
  ).toBeVisible();
  await expect(facts(page, "Cyberpunk")).toHaveText("GOG.com · 73 h");
  await expect(facts(page, "Hearts")).toHaveText("Steam · ★ 90");
  await expect(rowTitle(page, "Portal 2")).toHaveAttribute(
    "title",
    `Portal 2 · Steam · ★\u00a098 · 10 h\n${PORTAL_TIMES}`,
  );
  await expect(rowTitle(page, "Hearts")).toHaveAttribute(
    "title",
    "Hearts of Iron IV · Steam · ★\u00a090",
  );
  expect([...asked].sort()).toEqual(["15894", "1877", "72"]);

  await page.reload();
  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98 · 10 h");
  await add(page, "plain text");
  await expect(card(page, "plain text")).toHaveCount(1);
  expect(asked).toHaveLength(3);
});

test("Cards show with their previews while the times are held back, and a time that arrives re-renders only its Card", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await mockServer(page, async (route, times) => {
    await held;
    await route.fulfill({ json: { times } });
  });
  await open(page);
  const answered = page.waitForRequest("**/api/catalog/completion-times");
  await add(page, PORTAL, "plain text");
  await answered;
  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98");
  // Nothing counts them as loading either.
  await expect(page.getByText(/^Loading \d/)).toHaveCount(0);

  const renders = () =>
    page.evaluate(
      () =>
        (globalThis as { __sortpileRenders?: Record<string, number> })
          .__sortpileRenders?.["card"] ?? 0,
    );
  const before = await renders();
  release();
  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98 · 10 h");
  expect(await renders()).toBe(before + 1);
});

test("a failed request for the times leaves the Cards as they are", async ({
  page,
}) => {
  await mockServer(page, (route) => route.fulfill({ status: 500, body: "" }));
  await open(page);
  const failed = page.waitForResponse("**/api/catalog/completion-times");
  await add(page, PORTAL);
  await failed;
  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a typed time shows in place of IGDB's, survives a reload, undoes and clears", async ({
  page,
}) => {
  await mockServer(page);
  await open(page);
  await add(page, PORTAL);
  await expect(facts(page, "Portal 2")).toHaveText(/10 h$/);

  let dialog = await edit(page, "Portal 2");
  await expect(dialog).toContainText(PORTAL_TIMES);
  const link = dialog.getByRole("link", { name: "Search HowLongToBeat" });
  await expect(link).toHaveAttribute(
    "href",
    "https://howlongtobeat.com/?q=Portal%202",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  const field = dialog.getByRole("textbox", { name: "Your time in hours" });
  await field.fill("soon");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("hours");
  await field.fill("8.5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(facts(page, "Portal 2")).toHaveText("Steam · ★ 98 · 8½ h");
  await expect(facts(page, "Portal 2")).toHaveAttribute(
    "title",
    "Overwhelmingly Positive\nYour time",
  );

  await page.keyboard.press("Control+z");
  await expect(facts(page, "Portal 2")).toHaveText(/10 h$/);
  await page.keyboard.press("Control+y");
  await expect(facts(page, "Portal 2")).toHaveText(/8½ h$/);

  await page.reload();
  await expect(facts(page, "Portal 2")).toHaveText(/8½ h$/);
  dialog = await edit(page, "Portal 2");
  await expect(field).toHaveValue("8.5");
  await dialog.getByRole("button", { name: "Clear your time" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(facts(page, "Portal 2")).toHaveText(/10 h$/);
});

test("a typed time stays in sight when the Type changes, so that one that isn't a time can be corrected", async ({
  page,
}) => {
  await mockServer(page);
  await open(page);
  await add(page, PORTAL);
  const dialog = await edit(page, "Portal 2");
  const field = dialog.getByRole("textbox", { name: "Your time in hours" });
  await field.fill("soon");
  await dialog.getByRole("combobox", { name: "Type" }).selectOption("film");
  await expect(field).toBeVisible();
  await field.fill("");
  await expect(field).toHaveCount(0);
});
