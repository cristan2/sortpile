import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Item,
  type SourceKind,
  type State,
  type StoreFacts,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of V7 and V8: filtering the open Pile and the search of all Piles (SPEC §10.2, §10.3). Each
 * test restores a Backup with the Piles "Wishlist", "Library" and "Sales", of games, and "Films", with
 * none of the filters' facts, and a Board with an empty List "Todo".
 */

interface Row {
  readonly title: string;
  readonly facts?: StoreFacts;
  /** In cents, with the one before a discount. */
  readonly price?: readonly [amount: number, original?: number];
}

const LIBRARY: readonly Row[] = [
  { title: "Golf", facts: { hasDemo: true } },
  { title: "Hotel", facts: { hasDemo: false } },
];

/** Games with a Price and no other fact. */
const SALES: readonly Row[] = [{ title: "India", price: [300, 600] }];

const WISHLIST: readonly Row[] = [
  { title: "Echo", facts: { hasDemo: true, comingSoon: true } },
  { title: "Bravo", facts: { hasDemo: true, comingSoon: false } },
  {
    title: "Charlie",
    facts: { hasDemo: false, comingSoon: true },
    price: [500, 1000],
  },
  { title: "Delta" },
  {
    title: "Alpha",
    facts: { hasDemo: true, comingSoon: true },
    price: [900],
  },
];
const ALL = WISHLIST.map((row) => row.title);

function backup(): string {
  const now = Date.now();
  let time = now;
  const ctx: Context = { newId: sequentialIds("v7"), now: () => time++ };
  let state: State = emptyState();
  const addSource = (
    name: string,
    kind: SourceKind,
    host: string,
    rows: readonly Row[],
  ) => {
    state = apply(
      state,
      {
        kind: "addSource",
        source: {
          kind,
          name,
          config: {},
          type: kind === "steam-wishlist" ? "game" : "film",
        },
        rows: rows.map(({ title }) => ({
          targetUrl: `https://${host}/${title}`,
          preview: { title, site: host },
        })),
      },
      ctx,
    ).state;
  };
  const board = apply(state, { kind: "createBoard", name: "Games" }, ctx);
  state = apply(
    board.state,
    { kind: "addList", boardId: board.createdIds[0]!, title: "Todo" },
    ctx,
  ).state;
  addSource("Wishlist", "steam-wishlist", "wishlist.example", WISHLIST);
  addSource("Library", "steam-wishlist", "library.example", LIBRARY);
  addSource("Sales", "steam-wishlist", "sales.example", SALES);
  addSource("Films", "letterboxd-zip", "films.example", [{ title: "Film" }]);

  // A Source's row gives no store facts: the preview fetched for it does.
  const withFacts = (item: Item): Item => {
    const row = [...WISHLIST, ...LIBRARY, ...SALES].find(
      ({ title }) => title === item.preview?.title,
    );
    if (row === undefined || item.preview === undefined) return item;
    const [amount, originalAmount] = row.price ?? [];
    return {
      ...item,
      preview: {
        ...item.preview,
        ...(row.facts && { storeFacts: row.facts }),
        ...(amount !== undefined && {
          price: {
            amount,
            currency: "EUR",
            fetchedAt: now,
            ...(originalAmount !== undefined && { originalAmount }),
          },
        }),
      },
    };
  };
  const wishlist = Object.values(state.sources).find(
    (source) => source.name === "Wishlist",
  )!;
  return toBackup({
    ...state,
    items: Object.fromEntries(
      Object.entries(state.items).map(([id, item]) => [id, withFacts(item)]),
    ),
    settings: { ...state.settings, openPileId: wishlist.id },
  });
}

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const rowTitles = (page: Page) => panel(page).locator(".items > .item .title");
/** The open Pile's. */
const filterButton = (page: Page) =>
  panel(page).getByRole("button", { name: /^Filter (?!all piles)/ });
const filterAllButton = (page: Page) =>
  panel(page).getByRole("button", { name: /^Filter all piles/ });
const searchAll = (page: Page) =>
  panel(page).getByRole("searchbox", { name: "Search all piles" });
const results = (page: Page) =>
  panel(page).getByRole("region", { name: "Search results" });
const foundIn = (page: Page, pile: string) =>
  results(page).getByRole("region", { name: `Found in ${pile}` });
const foundTitles = (page: Page, pile: string) =>
  foundIn(page, pile).locator(".item .title");
const dropdown = (page: Page) =>
  page.getByRole("group", { name: "Filters", exact: true });
const field = (page: Page, name: string) =>
  dropdown(page).getByRole("radiogroup", { name, exact: true });
const choose = (page: Page, name: string, choice: string) =>
  field(page, name).getByText(choice, { exact: true }).click();
const chips = (page: Page) =>
  panel(page).getByRole("group", { name: "Active filters" });
const status = (page: Page) => panel(page).getByRole("status");
const openPile = (page: Page, name: string) =>
  panel(page)
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();

/** Sets the "Include prices" of a Pile's Source: without it, no Item there shows a Price. */
async function includePrices(
  page: Page,
  pile: string,
  on: boolean,
): Promise<void> {
  await page.getByRole("button", { name: `Pile menu: ${pile}` }).click();
  await page.getByRole("button", { name: "Settings…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Include prices" }).setChecked(on);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The owner's main use: the games with a demo that aren't released. */
async function filterDemos(page: Page): Promise<void> {
  await filterButton(page).click();
  await choose(page, "Has demo", "Include");
  await choose(page, "Released", "Exclude");
}

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => route.abort(),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "games.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup()),
  });
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
  await expect(rowTitles(page)).toHaveText(ALL);
});

test("Include and Exclude together show the unreleased games with a demo, and one click clears them", async ({
  page,
}) => {
  const sort = panel(page).getByRole("combobox", { name: "Sort Wishlist" });
  await sort.selectOption({ label: "Title A–Z" });
  await filterButton(page).click();
  // Only what some Item has data for, each with how many have it.
  await expect(dropdown(page).getByRole("radiogroup")).toHaveCount(3);
  await expect(field(page, "Released")).toHaveAccessibleDescription(
    "1 have it",
  );
  await expect(field(page, "Has demo")).toHaveAccessibleDescription(
    "3 have it",
  );
  await expect(field(page, "On sale")).toHaveAccessibleDescription("1 have it");
  await expect(
    dropdown(page).getByRole("button", { name: "Clear filters" }),
  ).toHaveCount(0);

  await choose(page, "Released", "Exclude");
  // Delta has no data: kept by Exclude, hidden by Include.
  await expect(rowTitles(page)).toHaveText([
    "Alpha",
    "Charlie",
    "Delta",
    "Echo",
  ]);
  await choose(page, "Has demo", "Include");
  await expect(rowTitles(page)).toHaveText(["Alpha", "Echo"]);
  await expect(status(page)).toHaveText("2 of 5 shown");

  // With the dropdown open.
  await dropdown(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(rowTitles(page)).toHaveText([...ALL].sort());
  await expect(
    field(page, "Has demo").getByRole("radio", { name: "Off" }),
  ).toBeChecked();
  await expect(chips(page)).toHaveCount(0);

  // With it closed, after the chips.
  await choose(page, "On sale", "Include");
  await expect(rowTitles(page)).toHaveText(["Charlie"]);
  await page.keyboard.press("Escape");
  await expect(dropdown(page)).toBeHidden();
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(rowTitles(page)).toHaveText([...ALL].sort());
  await expect(filterButton(page)).toBeFocused();
  await expect(sort).toHaveValue("title-asc");
});

test("the chips say what is active, and a click turns one off", async ({
  page,
}) => {
  await filterDemos(page);
  await expect(filterButton(page)).toHaveText(/\(2\)/);
  await page.keyboard.press("Escape");
  await expect(chips(page).getByRole("button")).toHaveText([
    /^Not: Released/,
    /^Has demo/,
    "Clear filters",
  ]);
  await chips(page).getByRole("button", { name: "Not: Released" }).click();
  await expect(rowTitles(page)).toHaveText(["Echo", "Bravo", "Alpha"]);
  await expect(
    chips(page).getByRole("button", { name: "Has demo" }),
  ).toBeFocused();
});

test("the search and the filter apply together, and clearing the filter keeps the search", async ({
  page,
}) => {
  await filterDemos(page);
  await page.keyboard.press("Escape");
  const search = panel(page).getByRole("searchbox", {
    name: "Search Wishlist",
  });
  await search.fill("al");
  await expect(rowTitles(page)).toHaveText(["Alpha"]);
  await expect(status(page)).toHaveText("1 of 5 shown");
  await search.fill("a");
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("a");
  await expect(rowTitles(page)).toHaveText([
    "Bravo",
    "Charlie",
    "Delta",
    "Alpha",
  ]);
});

test("each Pile keeps its own filter after a reload, and a Letterboxd Pile has none", async ({
  page,
}) => {
  await filterDemos(page);
  await page.keyboard.press("Escape");
  await openPile(page, "Library");
  await expect(rowTitles(page)).toHaveText(["Golf", "Hotel"]);
  await filterButton(page).click();
  await expect(dropdown(page).getByRole("radiogroup")).toHaveCount(1);
  await choose(page, "Has demo", "Exclude");
  await expect(rowTitles(page)).toHaveText(["Hotel"]);

  await page.reload();
  await expect(rowTitles(page)).toHaveText(["Hotel"]);
  await openPile(page, "Wishlist");
  await expect(rowTitles(page)).toHaveText(["Echo", "Alpha"]);
  await openPile(page, "Films");
  await expect(rowTitles(page)).toHaveText(["Film"]);
  await expect(filterButton(page)).toHaveCount(0);
});

test("a filter whose data is gone can still be turned off", async ({
  page,
}) => {
  await filterButton(page).click();
  await choose(page, "On sale", "Include");
  await page.keyboard.press("Escape");
  await expect(rowTitles(page)).toHaveText(["Charlie"]);

  // No Item of the Pile shows a Price any more.
  await includePrices(page, "Wishlist", false);
  await expect(rowTitles(page)).toHaveCount(0);

  await filterButton(page).click();
  await choose(page, "On sale", "Off");
  await expect(rowTitles(page)).toHaveText(ALL);
  await expect(field(page, "On sale")).toBeVisible();
  await page.keyboard.press("Escape");
  await filterButton(page).click();
  await expect(field(page, "On sale")).toHaveCount(0);
});

test("the Pile's name takes the focus when the Filter button goes with its last field", async ({
  page,
}) => {
  await openPile(page, "Sales");
  const header = panel(page).getByRole("button", { name: /^Sales/ });
  const excludeThenLoseThePrices = async () => {
    await filterButton(page).click();
    await expect(dropdown(page).getByRole("radiogroup")).toHaveCount(1);
    await choose(page, "On sale", "Exclude");
    await page.keyboard.press("Escape");
    await includePrices(page, "Sales", false);
  };

  // The chip's click.
  await excludeThenLoseThePrices();
  await chips(page).getByRole("button", { name: "Not: On sale" }).click();
  await expect(filterButton(page)).toHaveCount(0);
  await expect(header).toBeFocused();

  // The dropdown's own Off, once it closes.
  await includePrices(page, "Sales", true);
  await excludeThenLoseThePrices();
  await filterButton(page).click();
  await choose(page, "On sale", "Off");
  await page.keyboard.press("Escape");
  await expect(filterButton(page)).toHaveCount(0);
  await expect(header).toBeFocused();
});

test("the keyboard opens the dropdown, chooses, clears and closes it", async ({
  page,
}) => {
  await filterButton(page).focus();
  await page.keyboard.press("Enter");
  const radio = (name: string, choice: string) =>
    field(page, name).getByRole("radio", { name: choice });
  await expect(radio("Released", "Off")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(radio("Released", "Exclude")).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(radio("Has demo", "Off")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(rowTitles(page)).toHaveText(["Echo", "Alpha"]);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(rowTitles(page)).toHaveText(ALL);
  await expect(radio("Released", "Off")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dropdown(page)).toBeHidden();
  await expect(filterButton(page)).toBeFocused();
});

test("a filter of all Piles shows every Pile's matches, whatever the Piles' own filters", async ({
  page,
}) => {
  await filterButton(page).click();
  await choose(page, "Released", "Include");
  await page.keyboard.press("Escape");
  await expect(rowTitles(page)).toHaveText(["Bravo"]);

  await filterAllButton(page).click();
  // Counted over every Pile.
  await expect(field(page, "Has demo")).toHaveAccessibleDescription(
    "4 have it",
  );
  await expect(field(page, "On sale")).toHaveAccessibleDescription("2 have it");
  await choose(page, "Has demo", "Include");
  await expect(foundTitles(page, "Wishlist")).toHaveText([
    "Echo",
    "Bravo",
    "Alpha",
  ]);
  await expect(
    foundIn(page, "Wishlist").getByRole("button", { name: "Wishlist (3)" }),
  ).toBeVisible();
  await expect(foundTitles(page, "Library")).toHaveText(["Golf"]);
  await expect(foundIn(page, "Sales")).toHaveCount(0);
  await expect(status(page)).toHaveText("4 found");

  // Esc in the dropdown only closes it.
  await page.keyboard.press("Escape");
  await expect(dropdown(page)).toBeHidden();
  await expect(filterAllButton(page)).toBeFocused();
  await expect(results(page)).toBeVisible();

  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(results(page)).toHaveCount(0);
  await expect(filterAllButton(page)).toBeFocused();
  await expect(rowTitles(page)).toHaveText(["Bravo"]);
  await expect(chips(page).getByRole("button")).toHaveText([
    /^Released/,
    "Clear filters",
  ]);
});

test("the search and the filter of all Piles apply together, and each clears alone", async ({
  page,
}) => {
  await searchAll(page).fill("al");
  await filterAllButton(page).click();
  await choose(page, "Has demo", "Include");
  await page.keyboard.press("Escape");
  await expect(foundTitles(page, "Wishlist")).toHaveText(["Alpha"]);
  await expect(status(page)).toHaveText("1 found");

  // Esc in the box clears the text alone, and again does nothing.
  await searchAll(page).press("Escape");
  await expect(searchAll(page)).toHaveValue("");
  await expect(status(page)).toHaveText("4 found");
  await searchAll(page).press("Escape");
  await expect(status(page)).toHaveText("4 found");

  await searchAll(page).fill("o");
  await expect(foundTitles(page, "Library")).toHaveText(["Golf"]);
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(searchAll(page)).toHaveValue("o");
  await expect(foundTitles(page, "Library")).toHaveText(["Golf", "Hotel"]);
});

test("opening another Pile clears the filter of all Piles", async ({
  page,
}) => {
  await filterAllButton(page).click();
  await choose(page, "Has demo", "Include");
  await page.keyboard.press("Escape");
  await expect(results(page)).toBeVisible();

  // A new Source's Pile opens.
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill("Juliet");
  await dialog.getByRole("textbox", { name: "Name" }).fill("More");
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(rowTitles(page)).toHaveText(["Juliet"]);
  await expect(results(page)).toHaveCount(0);
  await expect(filterAllButton(page)).not.toHaveText(/\(/);
});

test("the filter of all Piles isn't saved, and leaves a List's suggestions alone", async ({
  page,
}) => {
  await filterAllButton(page).click();
  await choose(page, "Has demo", "Include");
  await page.keyboard.press("Escape");
  await expect(foundIn(page, "Library")).toBeVisible();

  await page
    .getByRole("textbox", { name: "Add card to Todo" })
    .pressSequentially("hotel");
  await expect(page.getByRole("option", { name: /Hotel/ })).toBeVisible();

  await page.reload();
  await expect(rowTitles(page)).toHaveText(ALL);
  await expect(results(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test("the dropdown shows whole and filters by tapping", async ({ page }) => {
    await filterButton(page).tap();
    const box = (await dropdown(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const include = field(page, "Has demo").getByText("Include");
    expect((await include.boundingBox())!.height).toBeGreaterThanOrEqual(32);
    await include.tap();
    await expect(rowTitles(page)).toHaveText(["Echo", "Bravo", "Alpha"]);
    // A tap outside closes it.
    await page.touchscreen.tap(200, 600);
    await expect(dropdown(page)).toBeHidden();
    await chips(page).getByRole("button", { name: "Clear filters" }).tap();
    await expect(rowTitles(page)).toHaveText(ALL);
  });
});
