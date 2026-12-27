import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { startOnBoard } from "./start.ts";

/**
 * User flows of K3: Goodreads shelves from the library export (SPEC §6 `goodreads-csv`), with Open Library's
 * answers mocked, and their refresh by a newer export, which is confirmed first (§4.4).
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
    await dialog.getByRole("checkbox", { name: shelf }).check();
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

test("a newer export says which Piles it changes, and refreshes them only once agreed", async ({
  page,
}) => {
  await addShelves(page, "Want to Read", "Currently Reading", "sand");
  const name = "Goodreads: Want to Read";
  const before = ["The Great Gatsby", "The Hobbit, or There and Back Again"];
  await expect(rowTitles(page)).toHaveText(before);

  // The Hobbit is now first, Gatsby read, one book new, and no book is on the shelf sand.
  const [header, ...lines] = EXPORT.trimEnd().split("\n");
  const newer = [
    header,
    ...lines
      .filter((line) => !line.startsWith("104,"))
      .map((line) =>
        line.startsWith("5907,")
          ? line.replace("to-read (#2)", "to-read (#1)")
          : line.startsWith("4671,")
            ? line.replace("to-read,to-read (#1),to-read", ",,read")
            : line,
      ),
    '11,A New Book,Ann Author,"Author, Ann",,"=""""","=""""",0,,Paperback,,,,,2026/04/01,to-read,to-read (#2),to-read,,,,0,0',
  ].join("\n");

  await refreshFrom(page, name, newer);
  const dialog = page.getByRole("dialog", {
    name: "Refresh from this export?",
  });
  await expect(dialog.getByRole("listitem")).toHaveText([
    `${name}: 1 added, 1 removed`,
    "Goodreads: Currently Reading: no Items added or removed",
    /Goodreads: sand: This export has no books on the shelf sand/,
  ]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rowTitles(page)).toHaveText(before);
  await expect(pile(page, name)).not.toContainText("The export refreshed");

  await refreshFrom(page, name, newer);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(rowTitles(page)).toHaveText(before);

  await refreshFrom(page, name, newer);
  await dialog.getByRole("button", { name: "Refresh 2 Piles" }).click();
  await expect(rowTitles(page)).toHaveText([
    "The Hobbit, or There and Back Again",
    "A New Book",
  ]);
  await expect(pile(page, name)).toContainText(
    "The export refreshed 2 Piles · 2 shelves in it aren't Sources yet",
  );
  await page.keyboard.press("Control+z");
  await expect(rowTitles(page)).toHaveText(before);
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
