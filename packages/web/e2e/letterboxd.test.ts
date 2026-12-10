import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

/**
 * User flows of F6: Letterboxd export ZIP Sources (SPEC §6, §4.4), on F1's fixture export of the
 * invented member `filmfan_demo`. Nothing is fetched from Letterboxd.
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
  const name = page.getByRole("textbox", { name: "Board name" });
  await name.fill("Films");
  await name.press("Enter");
});

test("adds the watchlist and a list from the export, then one newer ZIP refreshes both", async ({
  page,
}) => {
  const previews: string[] = [];
  await page.route("**/api/previews", async (route) => {
    previews.push(route.request().postData() ?? "");
    await route.fulfill({ json: { previews: {} } });
  });

  await page.getByRole("button", { name: "+ Add source" }).click();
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
    .getByRole("button", { name: "Refresh Letterboxd list: Cornetto trilogy" })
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

  // The export holds the diary, not yet a Source: the dialog offers it.
  await expect(dialog.getByRole("checkbox", { name: "Diary" })).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: "Cornetto trilogy" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();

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
    .getByRole("button", { name: "Refresh Letterboxd watchlist: filmfan_demo" })
    .click();
  await (
    await lacking
  ).setFiles(zip(changedExport({ "lists/cornetto-trilogy.csv": null })));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(rowTitles(page)).toHaveCount(5);
  const cornetto = "Letterboxd list: Cornetto trilogy";
  await expect(
    panel(page).getByRole("region", { name: cornetto, exact: true }),
  ).toContainText("This export has no list Cornetto trilogy.");
  await pileHeader(page, cornetto).click();
  await expect(rowTitles(page)).toHaveCount(3);
  // Letterboxd pages are never asked for (ADR 0004).
  expect(previews.filter((body) => body.includes("boxd"))).toEqual([]);
});

test("refuses another member's export, and Refresh all leaves the Piles alone", async ({
  page,
}) => {
  await page.getByRole("button", { name: "+ Add source" }).click();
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
  const diary = "Letterboxd diary: filmfan_demo";
  await expect(rowTitles(page).first()).toHaveText("Dune (2021)");
  await expect(rowTitles(page).last()).toHaveText("Pulp Fiction (1994)");

  await page.getByRole("button", { name: "Refresh all" }).click();
  await expect(panel(page)).not.toContainText("Upload a newer");

  const files = unzipSync(readFileSync(FIXTURE));
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Refresh ${diary}` }).click();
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
