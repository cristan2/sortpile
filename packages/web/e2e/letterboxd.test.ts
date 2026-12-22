import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { startOnBoard } from "./start.ts";

/**
 * User flows of F6 and F7: Letterboxd export ZIP Sources (SPEC §6, §4.4) and the diary's top-up from
 * its RSS feed (§4.3), on F1's fixture export of the invented member `filmfan_demo`. Nothing is fetched
 * from Letterboxd: the server's diary endpoint is replayed.
 */

const FIXTURE = new URL(
  "../test/fixtures/letterboxd/export.zip",
  import.meta.url,
);

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
const pileRegion = (page: Page, name: string) =>
  panel(page).getByRole("region", { name, exact: true });

/** The fixture export with some files changed, as a ZIP. */
function changedExport(changes: Record<string, string | null>): Buffer {
  const files = unzipSync(readFileSync(FIXTURE));
  for (const [path, text] of Object.entries(changes)) {
    if (text === null) delete files[path];
    else files[path] = strToU8(text);
  }
  return Buffer.from(zipSync(files));
}

const zip = (buffer: Buffer) => ({
  name: "letterboxd-filmfan_demo.zip",
  mimeType: "application/zip",
  buffer,
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await startOnBoard(page, "Films");
});

test("adds the watchlist and a list from the export, then one newer ZIP refreshes both", async ({
  page,
}) => {
  const previews: string[] = [];
  await page.route("**/api/previews", async (route) => {
    previews.push(route.request().postData() ?? "");
    await route.fulfill({ json: { previews: {} } });
  });

  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("letterboxd-zip");
  await dialog
    .getByLabel("Export ZIP")
    .setInputFiles(zip(readFileSync(FIXTURE)));
  await expect(
    dialog.getByRole("group", { name: "Add from filmfan_demo's export" }),
  ).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Watchlist" }).check();
  await dialog.getByRole("checkbox", { name: "Cornetto trilogy" }).check();
  await dialog.getByRole("button", { name: "Add sources" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(
    pileHeader(page, "Letterboxd watchlist: filmfan_demo"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(rowTitles(page)).toHaveText([
    "Spirited Away (2001)",
    "Amélie (2001)",
    "Blade Runner (1982)",
    "Oppenheimer (2023)",
    "Everything Everywhere All at Once (2022)",
  ]);
  await pileHeader(page, "Letterboxd list: Cornetto trilogy").click();
  await expect(rowTitles(page)).toHaveText([
    "Shaun of the Dead (2004)",
    "Hot Fuzz (2007)",
    "The World's End (2013)",
  ]);

  // A newer export: a film added to the watchlist, the list reordered, and the second list gone.
  const files = unzipSync(readFileSync(FIXTURE));
  const watchlist =
    strFromU8(files["watchlist.csv"]!) +
    "2026-12-09,Paddington 2,2017,https://boxd.it/dRhC\r\n";
  const list = strFromU8(files["lists/cornetto-trilogy.csv"]!)
    .replace("1,Shaun of the Dead", "4,Shaun of the Dead")
    .replace("3,The World's End", "1,The World's End");
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", {
      name: "Pile menu: Letterboxd list: Cornetto trilogy",
    })
    .click();
  await page
    .getByRole("button", { name: "Refresh from an export ZIP…" })
    .click();
  await (
    await chooser
  ).setFiles(
    zip(
      changedExport({
        "watchlist.csv": watchlist,
        "lists/cornetto-trilogy.csv": list,
        "lists/to-rewatch.csv": null,
      }),
    ),
  );

  // No dialog opens by itself (F9): the Pile says what the export refreshed, and that the diary, in it
  // but not yet a Source, can be added.
  const cornettoPile = pileRegion(page, "Letterboxd list: Cornetto trilogy");
  await expect(cornettoPile).toContainText(
    "The export refreshed 2 Piles · 1 file in it isn't a Source yet",
  );
  await expect(dialog).toHaveCount(0);
  await cornettoPile.getByRole("button", { name: "Add…" }).click();
  await expect(dialog).toContainText(
    "Your Piles are already refreshed from this export.",
  );
  await expect(dialog.getByRole("checkbox", { name: "Diary" })).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: "Cornetto trilogy" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(rowTitles(page)).toHaveText([
    "The World's End (2013)",
    "Hot Fuzz (2007)",
    "Shaun of the Dead (2004)",
  ]);
  await pileHeader(page, "Letterboxd watchlist: filmfan_demo").click();
  await expect(rowTitles(page)).toHaveText([
    "Spirited Away (2001)",
    "Amélie (2001)",
    "Blade Runner (1982)",
    "Oppenheimer (2023)",
    "Everything Everywhere All at Once (2022)",
    "Paddington 2 (2017)",
  ]);

  // An export without the list: the watchlist refreshes, and the list keeps its Pile and says why.
  const lacking = page.waitForEvent("filechooser");
  await page
    .getByRole("button", {
      name: "Pile menu: Letterboxd watchlist: filmfan_demo",
    })
    .click();
  await page
    .getByRole("button", { name: "Refresh from an export ZIP…" })
    .click();
  await (
    await lacking
  ).setFiles(zip(changedExport({ "lists/cornetto-trilogy.csv": null })));
  await expect(
    pileRegion(page, "Letterboxd watchlist: filmfan_demo"),
  ).toContainText(
    "The export refreshed 1 Pile · 2 files in it aren't Sources yet",
  );
  await expect(dialog).toHaveCount(0);
  await expect(rowTitles(page)).toHaveCount(5);
  const cornetto = "Letterboxd list: Cornetto trilogy";
  // A closed Pile shows no status line (F15): its error shows once it is opened.
  await pileHeader(page, cornetto).click();
  await expect(pileRegion(page, cornetto)).toContainText(
    "This export has no list Cornetto trilogy.",
  );
  // The earlier note is gone: that Pile's refresh since is this one's error.
  await expect(pileRegion(page, cornetto)).not.toContainText(
    "The export refreshed",
  );
  await expect(rowTitles(page)).toHaveCount(3);
  // Letterboxd pages are never asked for (ADR 0004).
  expect(previews.filter((body) => body.includes("boxd"))).toEqual([]);
});

/** Arrival is new to the diary; Dune and The World's End are in the export already. */
const DIARY_FEED = {
  items: [
    {
      title: "Arrival",
      year: 2016,
      url: "https://letterboxd.com/film/arrival-2016/",
      watchedAt: "2026-12-07",
      tmdbId: 329865,
    },
    {
      title: "Dune",
      year: 2021,
      url: "https://letterboxd.com/film/dune-2021/",
      watchedAt: "2026-12-05",
      tmdbId: 438631,
    },
    {
      title: "The World's End",
      year: 2013,
      url: "https://letterboxd.com/film/the-worlds-end/",
      watchedAt: "2026-11-27",
      tmdbId: 107985,
    },
  ],
};

/** Replays the server's diary endpoint with `DIARY_FEED`, and counts the requests. */
async function replayFeed(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/api/letterboxd/diary?*", async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ json: DIARY_FEED });
  });
  return asked;
}

/** Adds the diary alone from the fixture export. */
async function addDiary(page: Page): Promise<string> {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("letterboxd-zip");
  await dialog
    .getByLabel("Export ZIP")
    .setInputFiles(zip(readFileSync(FIXTURE)));
  await dialog.getByRole("checkbox", { name: "Diary" }).check();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rowTitles(page).first()).toHaveText("Dune (2021)");
  await expect(rowTitles(page).last()).toHaveText("Pulp Fiction (1994)");
  return "Letterboxd diary: filmfan_demo";
}

test("tops the diary up from its RSS feed, by its menu and by Refresh all, and an export still refreshes it", async ({
  page,
}) => {
  const asked = await replayFeed(page);
  const diary = await addDiary(page);
  await expect(rowTitles(page)).toHaveCount(8);

  await page.getByRole("button", { name: `Pile menu: ${diary}` }).click();
  await page
    .getByRole("button", { name: "Add new films from the RSS feed" })
    .click();
  // Arrival, watched last, comes first; the films already there stay, Dune paired by title and year.
  await expect(rowTitles(page)).toHaveCount(9);
  await expect(rowTitles(page).first()).toContainText(
    "letterboxd.com/film/arrival-2016",
  );
  await expect(rowTitles(page).nth(1)).toHaveText("Dune (2021)");
  await expect(rowTitles(page).last()).toHaveText("Pulp Fiction (1994)");
  expect(asked).toEqual([
    expect.stringContaining("/api/letterboxd/diary?user=filmfan_demo"),
  ]);

  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect.poll(() => asked.length).toBe(2);
  await expect(rowTitles(page)).toHaveCount(9);

  // Undo takes the top-ups back one at a time.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveCount(8);
  await page.keyboard.press("Control+Shift+z");
  await expect(rowTitles(page)).toHaveCount(9);

  // The menu offers both refreshes; the export's full refresh drops the film it lacks.
  await page.getByRole("button", { name: `Pile menu: ${diary}` }).click();
  await expect(
    page.getByRole("button", { name: "Add new films from the RSS feed" }),
  ).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Refresh from an export ZIP…" })
    .click();
  await (await chooser).setFiles(zip(readFileSync(FIXTURE)));
  await expect(rowTitles(page)).toHaveCount(8);
  await expect(rowTitles(page).first()).toHaveText("Dune (2021)");
  // The export's other files aren't Sources yet: the Pile's note offers them, with no dialog.
  await expect(pileRegion(page, diary)).toContainText(
    "The export refreshed 1 Pile · 3 files in it aren't Sources yet",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The note lasts until the Pile is refreshed again, here by Refresh all.
  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect(rowTitles(page)).toHaveCount(9);
  await expect(pileRegion(page, diary)).not.toContainText(
    "The export refreshed",
  );

  // The settings show the member, and offer automatic refresh, off.
  await page.getByRole("button", { name: `Pile menu: ${diary}` }).click();
  await page.getByRole("button", { name: "Settings…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Letterboxd member: filmfan_demo");
  await expect(
    dialog.getByRole("checkbox", { name: "Refresh automatically" }),
  ).not.toBeChecked();
});

test("refuses another member's export, and a failed top-up leaves the Pile alone", async ({
  page,
}) => {
  await page.route("**/api/letterboxd/diary?*", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "Letterboxd didn't answer. Try again later." },
    }),
  );
  const diary = await addDiary(page);

  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect(
    panel(page).getByRole("region", { name: diary, exact: true }),
  ).toContainText("Letterboxd didn't answer.");
  await expect(rowTitles(page)).toHaveCount(8);

  const files = unzipSync(readFileSync(FIXTURE));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Pile menu: ${diary}` }).click();
  await page
    .getByRole("button", { name: "Refresh from an export ZIP…" })
    .click();
  await (
    await chooser
  ).setFiles(
    zip(
      changedExport({
        "profile.csv": strFromU8(files["profile.csv"]!).replace(
          "filmfan_demo",
          "someone_else",
        ),
      }),
    ),
  );
  await expect(
    panel(page).getByRole("region", { name: diary, exact: true }),
  ).toContainText("This export belongs to someone_else, not filmfan_demo.");
  await expect(rowTitles(page)).toHaveCount(8);
});

test("an export with no new files refreshes the Pile, says so, and offers nothing to add", async ({
  page,
}) => {
  const diary = await addDiary(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Pile menu: ${diary}` }).click();
  await page
    .getByRole("button", { name: "Refresh from an export ZIP…" })
    .click();
  await (
    await chooser
  ).setFiles(
    zip(
      changedExport({
        "watchlist.csv": null,
        "lists/cornetto-trilogy.csv": null,
        "lists/to-rewatch.csv": null,
      }),
    ),
  );
  const pile = pileRegion(page, diary);
  await expect(pile).toContainText("Refreshed");
  await expect(pile).toContainText("The export refreshed 1 Pile");
  await expect(pile).not.toContainText("Sources yet");
  await expect(pile.getByRole("button", { name: "Add…" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rowTitles(page)).toHaveCount(8);
});
