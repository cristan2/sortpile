import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of K5: the shelves of an Open Library reading log (SPEC §6). The server's answers are routed in
 * the page, so no test calls Open Library. The person is made up.
 */

const USER = "book-fan";
const COVER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='3'/%3E";

const DUNE = { workId: "OL893414W", title: "Dune", authors: ["Frank Herbert"] };
const FAHRENHEIT = { workId: "OL103123W", title: "Fahrenheit 451" };
const HOBBIT = { workId: "OL27482W", title: "The Hobbit" };

type Answer = { status?: number; json: object };

/** Routes the server. The shelves' answers can be changed while the test runs. */
async function mockServer(page: Page, shelves: Record<string, Answer>) {
  const asked: string[] = [];
  await page.route("**/api/openlibrary/shelf?*", (route) => {
    const { searchParams } = new URL(route.request().url());
    const shelf = searchParams.get("shelf") ?? "";
    asked.push(`${searchParams.get("user")} ${shelf}`);
    return route.fulfill(shelves[shelf]!);
  });
  await page.route("**/api/catalog/match", (route) => {
    const { queries } = route.request().postDataJSON() as {
      queries: unknown[];
    };
    return route.fulfill({ json: { matches: queries.map(() => null) } });
  });
  await page.route("**/api/previews", (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const titles: Record<string, string> = Object.fromEntries(
      [DUNE, FAHRENHEIT, HOBBIT].map((book) => [book.workId, book.title]),
    );
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        {
          title: titles[url.split("/").at(-1)!],
          site: "Open Library",
          imageUrl: COVER,
          fetchedAt: Date.now(),
        },
      ]),
    );
    return route.fulfill({ json: { previews } });
  });
  return asked;
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const pileHeader = (page: Page, name: string) =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });
const rows = (page: Page) => panel(page).locator(".items > .item");

async function openDialog(page: Page, user: string) {
  await page.goto("/");
  await startOnBoard(page, "Books");
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("openlibrary-shelf");
  await dialog
    .getByRole("textbox", { name: "Open Library username" })
    .fill(user);
  return dialog;
}

async function pileCommand(page: Page, pile: string, command: string) {
  await page.getByRole("button", { name: `Pile menu: ${pile}` }).click();
  await page.getByRole("button", { name: command, exact: true }).click();
}

const WANT = `Open Library Want to Read: ${USER}`;
const READ = `Open Library Already Read: ${USER}`;

test("each shelf ticked becomes a Pile of its books, with covers, in one step", async ({
  page,
}) => {
  const asked = await mockServer(page, {
    "want-to-read": { json: { items: [DUNE, FAHRENHEIT] } },
    "already-read": { json: { items: [HOBBIT] } },
  });
  const dialog = await openDialog(
    page,
    `https://openlibrary.org/people/${USER}`,
  );
  const want = dialog.getByRole("checkbox", { name: "Want to Read" });
  await expect(want).toBeChecked();
  await expect(
    dialog.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue(WANT);
  await expect(
    dialog.getByRole("checkbox", { name: /Include prices/ }),
  ).toHaveCount(0);
  await want.uncheck();
  await expect(
    dialog.getByRole("button", { name: "Add source" }),
  ).toBeDisabled();
  await want.check();
  // Each is named for its shelf, whatever was in the Name field.
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("");
  await dialog.getByRole("checkbox", { name: "Already Read" }).check();
  await expect(
    dialog.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add sources" }).click();
  await expect(dialog).toHaveCount(0);

  expect(asked).toEqual([`${USER} want-to-read`, `${USER} already-read`]);
  await expect(pileHeader(page, WANT)).toHaveAttribute("aria-expanded", "true");
  await expect(pileHeader(page, READ)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText("Dune");
  await expect(rows(page).nth(1)).toContainText("Fahrenheit 451");
  await expect(rows(page).nth(0).locator("img")).toHaveAttribute("src", COVER);

  await page.keyboard.press("Control+z");
  await expect(pileHeader(page, WANT)).toHaveCount(0);
  await expect(pileHeader(page, READ)).toHaveCount(0);
});

test("a refresh follows the shelf, a part of it or a failure removes nothing, and an empty one empties its Pile", async ({
  page,
}) => {
  const shelves: Record<string, Answer> = {
    "want-to-read": { json: { items: [DUNE, FAHRENHEIT] } },
  };
  await mockServer(page, shelves);
  const dialog = await openDialog(page, USER);
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(rows(page)).toHaveCount(2);
  const refreshed = async (answer: Answer) => {
    shelves["want-to-read"] = answer;
    await pileCommand(page, WANT, "Refresh");
  };

  await refreshed({ json: { items: [HOBBIT, DUNE] } });
  await expect(rows(page).nth(0)).toContainText("The Hobbit");
  await expect(rows(page)).toHaveCount(2);

  await refreshed({ json: { items: [FAHRENHEIT], total: 150 } });
  await expect(panel(page).getByRole("alert")).toContainText(
    "Open Library returned only 1 of 150 books on this shelf.",
  );
  await expect(rows(page)).toHaveCount(3);

  await refreshed({
    status: 404,
    json: { error: "This Open Library reading log is private." },
  });
  await expect(panel(page).getByRole("alert")).toContainText("is private");
  await expect(rows(page)).toHaveCount(3);

  await refreshed({ json: { items: [] } });
  await expect(rows(page)).toHaveCount(0);
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  await expect(pileHeader(page, WANT)).toBeVisible();
});

test("one shelf that fails adds none of them, and the settings change the shelf", async ({
  page,
}) => {
  const shelves: Record<string, Answer> = {
    "want-to-read": { json: { items: [DUNE] } },
    "currently-reading": {
      status: 502,
      json: { error: "Open Library is busy." },
    },
  };
  await mockServer(page, shelves);
  const dialog = await openDialog(page, USER);
  const current = dialog.getByRole("checkbox", { name: "Currently Reading" });
  await current.check();
  await dialog.getByRole("button", { name: "Add sources" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Open Library is busy.");
  await expect(pileHeader(page, "Open Library")).toHaveCount(0);
  await current.uncheck();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(rows(page)).toHaveCount(1);

  shelves["already-read"] = { json: { items: [HOBBIT] } };
  await pileCommand(page, WANT, "Settings…");
  await dialog
    .getByRole("combobox", { name: "Shelf" })
    .selectOption("already-read");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await pileCommand(page, WANT, "Refresh");
  await expect(rows(page)).toHaveText(/The Hobbit/);
});
