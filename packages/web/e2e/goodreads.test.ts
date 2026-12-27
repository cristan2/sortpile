import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of K3: Goodreads shelves from the library export (SPEC §6 `goodreads-csv`), with Open Library's
 * answers mocked, and their refresh by a newer export, whose Piles the person chooses (§4.4, K6).
 */

const EXPORT = readFileSync(
  new URL(
    "../test/fixtures/goodreads/goodreads_library_export.csv",
    import.meta.url,
  ),
  "utf8",
);
const DUNE_WORK = "https://openlibrary.org/works/OL893415W";
const COVER = "https://covers.openlibrary.org/b/id/1-M.jpg";
/** A 1×1 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const csv = (text: string) => ({
  name: "goodreads_library_export.csv",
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
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("goodreads-csv");
  return dialog;
}

async function addShelves(page: Page, ...shelves: string[]) {
  const dialog = await openDialog(page);
  await dialog.getByLabel("Library export CSV").setInputFiles(csv(EXPORT));
  for (const shelf of shelves)
    await dialog
      .getByRole("checkbox", { name: new RegExp(`^${shelf} \\(`) })
      .check();
  await dialog
    .getByRole("button", {
      name: shelves.length > 1 ? "Add sources" : "Add source",
    })
    .click();
  await expect(dialog).toHaveCount(0);
}

async function refreshFrom(page: Page, name: string, text: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: `Pile menu: ${name}` }).click();
  await page
    .getByRole("button", { name: "Refresh from a library export…" })
    .click();
  await (await chooser).setFiles(csv(text));
}

/** Every request, and Open Library's answers: it knows Dune, under another title, and no other book. */
let sent: string[];

test.beforeEach(async ({ page }) => {
  sent = [];
  page.on("request", (request) =>
    sent.push(`${request.url()} ${request.postData() ?? ""}`),
  );
  await page.route("**/api/catalog/match", async (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: { isbn?: string }[];
    };
    await route.fulfill({
      json: {
        matches: queries.map(({ isbn }) =>
          isbn === "9780441013593"
            ? { catalog: "openlibrary", id: "OL893415W", url: DUNE_WORK }
            : null,
        ),
      },
    });
  });
  await page.route("**/api/previews", (route) =>
    route.fulfill({
      json: {
        previews: {
          [DUNE_WORK]: {
            title: "Дюна",
            site: "Open Library",
            authors: ["Френк Герберт"],
            imageUrl: COVER,
            rating: 86,
            releaseDate: "1965",
            fetchedAt: Date.now(),
          },
        },
      },
    }),
  );
  await page.route(COVER, (route) =>
    route.fulfill({ contentType: "image/png", body: PNG }),
  );
  await page.goto("/");
  await startOnBoard(page, "Books");
});

test("adds the chosen shelves with covers, the row's titles and tags, and sends nothing private", async ({
  page,
}) => {
  const dialog = await openDialog(page);
  await expect(dialog).toContainText("My Books, Import and export");
  await expect(dialog.getByRole("combobox", { name: "Type" })).toHaveValue(
    "book",
  );
  await expect(
    dialog.getByRole("checkbox", { name: "Use shared metadata" }),
  ).toBeChecked();
  await dialog.getByLabel("Library export CSV").setInputFiles(csv(EXPORT));
  await expect(
    dialog.getByRole("group", { name: "Add shelves" }).getByRole("checkbox"),
  ).toHaveCount(5);
  await dialog
    .getByRole("checkbox", { name: "Read (2 books)", exact: true })
    .check();
  await dialog
    .getByRole("checkbox", { name: "Want to Read (2 books)" })
    .check();
  await dialog.getByRole("button", { name: "Add sources" }).click();
  await expect(dialog).toHaveCount(0);

  // The matched book has the cover, year and rating of its work, under the row's own title and author.
  await panel(page)
    .getByRole("button", { name: /^Goodreads: Read/ })
    .click();
  await expect(rowTitles(page)).toHaveText([
    "Dune (Dune, #1)",
    "Povești inventate",
  ]);
  const dune = rows(page).first();
  await expect(dune.locator("img")).toHaveAttribute("src", COVER);
  await expect(dune.locator("[title]").first()).toHaveAttribute(
    "title",
    /Goodreads · Frank Herbert · 1965 · ★\s86/,
  );
  // The other has only its row, no warning, and is placed like any Item.
  const invented = rows(page).nth(1);
  await expect(invented.locator("[title]").first()).toHaveAttribute(
    "title",
    /Goodreads · Autor Inventat/,
  );
  await expect(invented.getByRole("img")).toHaveCount(0);
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const next = page.getByRole("region", { name: "Next", exact: true });
  await dragTo(page, invented, next.getByRole("textbox"));
  await expect(page.locator(".cards > .card .title")).toHaveText(
    "Povești inventate",
  );
  await dragTo(page, rows(page).first(), page.locator(".cards > .card"));
  await page.locator(".cards > .card", { hasText: "Dune" }).dblclick();
  const editor = page.getByRole("dialog", { name: "Edit card" });
  await expect(editor).toContainText("sand");
  await expect(editor).toContainText("favourites");
  await editor.getByRole("button", { name: "Cancel" }).click();

  await panel(page)
    .getByRole("button", { name: /^Goodreads: Want to Read/ })
    .click();
  await expect(rowTitles(page)).toHaveText([
    "The Great Gatsby",
    "The Hobbit, or There and Back Again",
  ]);

  // Only ISBNs and Goodreads ids left the browser, and no request went to Goodreads or asked for its pages.
  expect(sent.some((request) => request.includes("9780261102217"))).toBe(true);
  expect(
    sent.filter((request) =>
      /goodreads\.com|made-up|Dune|Herbert|Gatsby|Povești|favourites/i.test(
        request.replace(/\/src\/\S*/g, ""),
      ),
    ),
  ).toEqual([]);
});

/** The Hobbit is now first, Gatsby read, one book new, and no book is on the shelf favourites. */
const NEWER = (() => {
  const [header, ...lines] = EXPORT.trimEnd().split("\n");
  return [
    header,
    ...lines.map((line) =>
      line.startsWith("104,")
        ? line.replace(', favourites"', '"').replace(', favourites (#1)"', '"')
        : line.startsWith("1885,")
          ? line
              .replace(', favourites"', '"')
              .replace(', favourites (#2)"', '"')
          : line.startsWith("5907,")
            ? line.replace("to-read (#2)", "to-read (#1)")
            : line.startsWith("4671,")
              ? line.replace("to-read,to-read (#1),to-read", ",,read")
              : line,
    ),
    '11,A New Book,Ann Author,"Author, Ann",,"=""""","=""""",0,,Paperback,,,,,2026/04/01,to-read,to-read (#2),to-read,,,,0,0',
  ].join("\n");
})();

const refreshDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Refresh from this export?" });

/** Everything stored: what must not change is compared whole, times included. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("sortpile");
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const all = open.result
            .transaction("sources")
            .objectStore("sources")
            .getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(JSON.stringify(all.result));
          };
        };
      }),
  );

/** A List with a Card for the first Item of the open Pile. */
async function placeFirst(page: Page) {
  await page.getByRole("button", { name: "+ Add list" }).click();
  const field = page.getByRole("textbox", { name: "New list title" });
  await field.fill("Next");
  await field.press("Enter");
  await field.press("Escape");
  const next = page.getByRole("region", { name: "Next", exact: true });
  await dragTo(page, rows(page).first(), next.getByRole("textbox"));
  await expect(page.locator(".cards > .card")).toHaveCount(1);
}

const openPile = (page: Page, name: string) =>
  pile(page, name).locator("button.header").click();

test("a newer export refreshes only the Piles left ticked, in one undo step", async ({
  page,
}) => {
  await addShelves(page, "Want to Read", "Currently Reading", "favourites");
  const name = "Goodreads: Want to Read";
  const before = ["The Great Gatsby", "The Hobbit, or There and Back Again"];
  await expect(rowTitles(page)).toHaveText(before);
  const untouched = await stored(page);

  await refreshFrom(page, name, NEWER);
  const dialog = refreshDialog(page);
  const box = (shelf: string) =>
    dialog.getByRole("checkbox", { name: `Goodreads: ${shelf}`, exact: true });
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  await expect(box("Want to Read")).toBeChecked();
  await expect(box("Want to Read")).toHaveAccessibleDescription(
    "1 added, 1 removed",
  );
  await expect(box("Currently Reading")).toBeChecked();
  await expect(box("Currently Reading")).toHaveAccessibleDescription(
    "no Items added or removed",
  );
  await expect(box("favourites")).not.toBeChecked();
  await expect(box("favourites")).toHaveAccessibleDescription(
    "not in this export: deleted or renamed at Goodreads?",
  );
  await expect(
    dialog.getByRole("button", { name: "Refresh 2 Piles", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(pile(page, name)).not.toContainText("The export refreshed");

  await refreshFrom(page, name, NEWER);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await stored(page)).toBe(untouched);

  // By keyboard: the first checkbox has the focus. With nothing ticked there is nothing to do.
  await refreshFrom(page, name, NEWER);
  await expect(box("Want to Read")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(box("Currently Reading")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    dialog.getByRole("button", { name: "Refresh 1 Pile", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(
    dialog.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Space");
  await dialog.getByRole("button", { name: "Refresh 1 Pile" }).click();
  await expect(rowTitles(page)).toHaveText([
    "The Hobbit, or There and Back Again",
    "A New Book",
  ]);
  await expect(pile(page, name)).toContainText(
    "The export refreshed 1 Pile and left 2 as they were · 2 shelves in it aren't Sources yet",
  );
  // The Piles left out are as they were, their last refresh time and the lack of an error included.
  const others = (all: string) =>
    (JSON.parse(all) as { name: string }[]).filter(
      (source) => source.name !== name,
    );
  expect(others(await stored(page))).toEqual(others(untouched));

  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText(before);
  await expect(pile(page, name)).not.toContainText("The export refreshed");
});

test("a Pile whose shelf the export lacks is emptied once ticked, and its Card stays", async ({
  page,
}) => {
  await addShelves(page, "Want to Read", "favourites");
  const name = "Goodreads: favourites";
  await openPile(page, name);
  const before = ["Dune (Dune, #1)", "Pride and Prejudice"];
  await expect(rowTitles(page)).toHaveText(before);
  await placeFirst(page);
  await page.getByRole("checkbox", { name: "Show placed" }).check();

  await refreshFrom(page, name, NEWER);
  const dialog = refreshDialog(page);
  await dialog.getByRole("checkbox", { name: "Want to Read" }).uncheck();
  const box = dialog.getByRole("checkbox", { name });
  const emptied = dialog.getByRole("listitem").getByRole("status");
  await box.check();
  await expect(
    dialog.getByRole("button", { name: "Empty 1 Pile", exact: true }),
  ).toBeEnabled();
  await dialog.getByRole("checkbox", { name: "Want to Read" }).check();
  const button = dialog.getByRole("button", {
    name: "Refresh 1 Pile, empty 1",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await expect(emptied).toHaveText(
    "Removes all 2 Items; the 1 with a Card moves to My pile.",
  );

  // The data changes behind the dialog, as Sync can: the words follow it.
  const behind = (key: string) =>
    page.evaluate(
      (pressed) =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: pressed,
            ctrlKey: true,
            bubbles: true,
          }),
        ),
      key,
    );
  await behind("z");
  await expect(emptied).toHaveText("Removes all 2 Items.");
  await behind("y");
  await expect(emptied).toContainText("the 1 with a Card");

  await button.click();
  await expect(rows(page)).toHaveCount(0);
  await expect(pile(page, name)).toContainText(
    "The export refreshed 1 Pile and emptied 1 ·",
  );
  await expect(page.locator(".cards > .card .title")).toHaveText(
    "Dune (Dune, #1)",
  );
  await openPile(page, "My pile");
  await expect(rowTitles(page)).toHaveText(["Dune (Dune, #1)"]);

  // One undo brings both Piles back.
  await page.keyboard.press("Control+z");
  await expect(rows(page)).toHaveCount(0);
  await openPile(page, name);
  await expect(rowTitles(page)).toHaveText(before);
  await openPile(page, "Goodreads: Want to Read");
  await expect(rowTitles(page)).toHaveText([
    "The Great Gatsby",
    "The Hobbit, or There and Back Again",
  ]);
});

test("one shelf can be two people's Piles, and a refresh of one leaves the other", async ({
  page,
}) => {
  await addShelves(page, "Want to Read");
  const mine = "Goodreads: Want to Read";
  const theirs = `${mine} (2)`;
  const dialog = await openDialog(page);
  await dialog.getByLabel("Library export CSV").setInputFiles(csv(NEWER));
  const again = dialog.getByRole("checkbox", {
    name: "Want to Read (2 books), already a Pile",
  });
  await expect(again).not.toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: "sand (1 book)", exact: true }),
  ).toBeVisible();
  await again.check();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  const newer = ["The Hobbit, or There and Back Again", "A New Book"];
  await expect(pile(page, theirs)).toBeVisible();
  await expect(rowTitles(page)).toHaveText(newer);

  // From the Pile that is left out: its note goes with the refresh it tells of.
  await refreshFrom(page, theirs, EXPORT);
  const choose = refreshDialog(page);
  const mineBox = choose.getByRole("checkbox", { name: mine, exact: true });
  const theirsBox = choose.getByRole("checkbox", { name: theirs });
  // One export fits one of the two: the Pile it was uploaded to.
  await expect(theirsBox).toBeChecked();
  await expect(mineBox).not.toBeChecked();
  await expect(mineBox).toHaveAccessibleDescription(
    "no Items added or removed another Pile has this shelf too: tick the one this export is for",
  );
  await mineBox.check();
  await theirsBox.uncheck();
  await choose.getByRole("button", { name: "Refresh 1 Pile" }).click();
  await expect(rowTitles(page)).toHaveText(newer);
  await expect(pile(page, theirs)).toContainText(
    "The export refreshed 1 Pile and left 1 as it was · 4 shelves in it aren't Sources yet",
  );
  await pile(page, theirs).getByRole("button", { name: "Add…" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "The Piles you chose are already refreshed from this export.",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.keyboard.press("Control+z");
  await expect(pile(page, theirs)).not.toContainText("The export refreshed");

  // From another shelf's Pile, neither of the two starts ticked.
  await addShelves(page, "Read");
  await refreshFrom(page, "Goodreads: Read", EXPORT);
  await expect(
    choose.getByRole("checkbox", { name: "Goodreads: Read" }),
  ).toBeChecked();
  await expect(mineBox).not.toBeChecked();
  await expect(theirsBox).not.toBeChecked();
  await expect(
    choose.getByRole("button", { name: "Refresh 1 Pile", exact: true }),
  ).toBeEnabled();
});

test("a refresh offers no shelf to add once each is a Pile", async ({
  page,
}) => {
  await addShelves(
    page,
    "Want to Read",
    "Currently Reading",
    "Read",
    "favourites",
    "sand",
  );
  const name = "Goodreads: Want to Read";
  await refreshFrom(page, name, EXPORT);
  await refreshDialog(page)
    .getByRole("button", { name: "Refresh 5 Piles" })
    .click();
  await expect(pile(page, name)).toContainText("The export refreshed 5 Piles");
  await expect(
    pile(page, name).getByRole("button", { name: "Add…" }),
  ).toHaveCount(0);
});

test("refuses another CSV file and an empty one, and keeps the Pile", async ({
  page,
}) => {
  const other = "Date,Name\n2026-01-01,Alpha\n";
  const dialog = await openDialog(page);
  for (const text of [other, ""]) {
    await dialog.getByLabel("Library export CSV").setInputFiles(csv(text));
    await expect(dialog.getByRole("alert")).toContainText(
      "This file isn't a Goodreads library export.",
    );
    await expect(
      dialog.getByRole("button", { name: "Add source" }),
    ).toBeDisabled();
  }
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await addShelves(page, "Currently Reading");
  const name = "Goodreads: Currently Reading";
  for (const text of [other, ""]) {
    await refreshFrom(page, name, text);
    await expect(pile(page, name).getByRole("alert")).toContainText(
      "This file isn't a Goodreads library export.",
    );
    await expect(rowTitles(page)).toHaveText(["Pride and Prejudice"]);
  }
});
