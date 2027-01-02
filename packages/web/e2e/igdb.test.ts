import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of G2: Steam games get their IGDB catalog entry by appid, from a Source or added by hand,
 * and show IGDB's preview in catalog mode (SPEC §5.5.3, §5.5.4). The server's answers are routed in the
 * page, shaped as the recorded IGDB answers give them (`packages/server/test/fixtures/igdb/`). The
 * steamID64 is invented.
 */

const STEAM_ID = "76500000000000001";
const IGDB_PORTAL_2 = "https://www.igdb.com/games/portal-2";
const IGDB_STARDEW = "https://www.igdb.com/games/stardew-valley";
const COVER =
  "https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg";

/** A 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** What IGDB's `external_games` gave for these appids (G1 §5). */
const ENTRIES: Readonly<Record<string, object>> = {
  "620": { catalog: "igdb", id: "72", url: IGDB_PORTAL_2 },
  "413150": { catalog: "igdb", id: "17000", url: IGDB_STARDEW },
};

interface Requests {
  catalog: unknown[];
  previews: string[];
}

async function mockServer(page: Page): Promise<Requests> {
  const requests: Requests = { catalog: [], previews: [] };
  await page.route("**/api/steam/resolve?*", (route) =>
    route.fulfill({
      json: { steamId: STEAM_ID, personaName: "Example Player" },
    }),
  );
  await page.route("**/api/steam/wishlist?*", (route) =>
    route.fulfill({
      json: {
        items: [{ appid: 620, priority: 1, addedAt: 1_600_000_000_000 }],
      },
    }),
  );
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: { steamAppId?: string }[];
    };
    requests.catalog.push(...queries);
    const matches = queries.map((query) =>
      query.steamAppId === undefined
        ? null
        : (ENTRIES[query.steamAppId] ?? null),
    );
    await route.fulfill({ json: { matches } });
  });
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    requests.previews.push(...urls);
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        url === IGDB_PORTAL_2
          ? {
              title: "Portal 2",
              site: "IGDB",
              imageUrl: COVER,
              rating: 92,
              releaseDate: "2011-04-18",
              fetchedAt: Date.now(),
              providerTags: ["Platform", "Puzzle", "Adventure"],
            }
          : url.includes("store.steampowered.com/app/620")
            ? {
                title: "Portal 2 (Steam)",
                site: "Steam",
                fetchedAt: Date.now(),
              }
            : { error: "Unknown" },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
  await page.route(COVER, (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  return requests;
}

let requests: Requests;

test.beforeEach(async ({ page }) => {
  requests = await mockServer(page);
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
});

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });

test("a wishlist game and a hand-added one both get their IGDB entry, and catalog mode shows IGDB's preview", async ({
  page,
}) => {
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Source" })
    .selectOption("steam-wishlist");
  await dialog.getByRole("textbox", { name: "Steam profile" }).fill(STEAM_ID);
  // Off by default for games: IGDB's preview has no Price and no store facts (§5.5.3).
  await expect(
    dialog.getByRole("checkbox", {
      name: "Use shared metadata",
    }),
  ).not.toBeChecked();
  await dialog.getByRole("button", { name: "Add pile" }).click();
  await expect(dialog).toHaveCount(0);

  const add = page.getByRole("textbox", { name: "Add card to Next" });
  await add.fill("https://store.steampowered.com/app/413150/Stardew_Valley/");
  await add.press("Enter");
  await add.blur();

  await expect
    .poll(() => requests.catalog)
    .toEqual(
      expect.arrayContaining([{ steamAppId: "620" }, { steamAppId: "413150" }]),
    );
  // The hand-added game has its entry: the editor offers IGDB.
  await card(page, "413150").locator(".details").dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  await expect(editor.getByRole("radio", { name: "IGDB" })).toBeEnabled();
  await expect(
    editor.getByRole("radio", { name: "Its own page" }),
  ).toBeChecked();
  await editor.getByRole("button", { name: "Cancel" }).click();

  // The wishlist game keeps its store page's preview until it is switched to IGDB.
  const pile = page.getByRole("complementary", { name: "Piles" });
  await expect(pile.locator(".items > .item .title")).toHaveText(
    "Portal 2 (Steam)",
  );
  expect(requests.previews).not.toContain(IGDB_PORTAL_2);
  const next = page.getByRole("region", { name: "Next", exact: true });
  await dragTo(page, pile.locator(".items > .item"), next.getByRole("textbox"));
  await card(page, "Portal 2 (Steam)").locator(".details").dblclick();
  await editor.getByRole("radio", { name: "IGDB" }).check();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);
  // Placed, so its Pile row is hidden: its Card shows IGDB's preview.
  const portal = card(page, "Portal 2");
  await expect(portal.locator(".title")).toHaveText("Portal 2");
  await expect(portal.locator(".image")).toHaveAttribute(
    "style",
    new RegExp(COVER.replaceAll(/[./]/g, "\\$&")),
  );
  expect(requests.previews).toContain(IGDB_PORTAL_2);
});

test("an Own pile of games on shared metadata shows IGDB's preview of a Steam link, set when made or later", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  const type = dialog.getByRole("combobox", { name: "Type" });
  const shared = dialog.getByRole("checkbox", { name: "Use shared metadata" });
  const rows = page.locator(".items > .item");
  const openSettings = async () => {
    await page.getByRole("button", { name: "Pile menu: To play" }).click();
    await page.getByRole("button", { name: "Settings…" }).click();
  };
  const add = async (text: string) => {
    const box = page.getByRole("textbox", { name: "Add to To play" });
    await box.fill(text);
    await box.press("Enter");
  };
  await page.getByRole("button", { name: "+ Add pile…" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("To play");
  await type.selectOption("game");
  await shared.check();
  await dialog.getByRole("button", { name: "Add pile" }).click();
  await add("https://store.steampowered.com/app/620/");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator(".title")).toHaveText("Portal 2");

  // Off again: what is there stays, until the settings are applied to all.
  await openSettings();
  await expect(dialog).toHaveAccessibleName("Pile settings");
  await expect(type).toHaveValue("game");
  await shared.uncheck();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Played");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows.locator(".title")).toHaveText("Portal 2");
  await page.keyboard.press("Control+z");

  await openSettings();
  await expect(shared).toBeChecked();
  await shared.uncheck();
  await dialog
    .getByRole("button", { name: "Save and apply to all Items" })
    .click();
  await expect(rows.locator(".title")).toHaveText("Portal 2 (Steam)");
  await page.keyboard.press("Control+z");
  await expect(rows.locator(".title")).toHaveText("Portal 2");
  await openSettings();
  await expect(shared).toBeChecked();
});

test("About credits IGDB", async ({ page }) => {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "About" }).click();
  const about = page.getByRole("dialog", { name: "About sortpile" });
  await expect(about.getByRole("link", { name: "IGDB" })).toHaveAttribute(
    "href",
    "https://www.igdb.com/",
  );
});
