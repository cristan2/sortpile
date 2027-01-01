import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
  type State,
  type StoreFacts,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";
import { dragTo } from "./pointer.ts";
import { boardPicker } from "./start.ts";

/**
 * User flows of V9: filtering every List of a Board (SPEC §7.6, §10.2, §10.3). Each test restores a Backup
 * with the Board "Games", whose Lists "Next" and "Later" hold games and a note, and the Board "Films",
 * whose one Card has none of the filters' facts.
 */

interface Game {
  readonly title: string;
  readonly facts?: StoreFacts;
  /** In euros. */
  readonly price: number;
}

const NEXT: readonly Game[] = [
  { title: "Alpha", facts: { hasDemo: true, comingSoon: true }, price: 1 },
  { title: "Bravo", facts: { hasDemo: false, comingSoon: true }, price: 2 },
  { title: "Charlie", facts: { hasDemo: true, comingSoon: false }, price: 4 },
  { title: "Delta", facts: { hasDemo: true, comingSoon: true }, price: 8 },
];
const LATER: readonly Game[] = [
  { title: "Echo", facts: { hasDemo: true, comingSoon: true }, price: 16 },
  { title: "Foxtrot", facts: { hasDemo: false }, price: 32 },
];
const NOTE = "Ask Sam";
const NEXT_TITLES = NEXT.map((game) => game.title);
const LATER_TITLES = [...LATER.map((game) => game.title), NOTE];

function backup(): string {
  const now = Date.now();
  let time = now;
  const ctx: Context = { newId: sequentialIds("v9"), now: () => time++ };
  let state: State = emptyState();
  const run = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const games = [...NEXT, ...LATER];
  run({
    kind: "addSource",
    source: {
      kind: "steam-wishlist",
      name: "Wishlist",
      config: {},
      type: "game",
    },
    rows: games.map(({ title }) => ({
      targetUrl: `https://games.example/${title}`,
      preview: { title, site: "games.example" },
    })),
  });
  const addBoard = (name: string, lists: Record<string, readonly string[]>) => {
    const boardId = run({ kind: "createBoard", name })[0]!;
    for (const [title, cards] of Object.entries(lists)) {
      const listId = run({ kind: "addList", boardId, title })[0]!;
      for (const [index, card] of cards.entries()) {
        const item = Object.values(state.items).find(
          ({ preview }) => preview?.title === card,
        );
        run(
          item === undefined
            ? { kind: "addItemsFromLines", text: card, listId }
            : { kind: "placeItem", itemId: item.id, listId, index },
        );
      }
    }
    return boardId;
  };
  const activeBoardId = addBoard("Games", {
    Next: NEXT_TITLES,
    Later: LATER_TITLES,
  });
  addBoard("Films", { Watch: ["A film"] });

  // A Source's row gives no store facts: the preview fetched for it does.
  const items = Object.fromEntries(
    Object.entries(state.items).map(([id, item]) => {
      const game = games.find(({ title }) => title === item.preview?.title);
      if (game === undefined || item.preview === undefined) return [id, item];
      const preview = {
        ...item.preview,
        ...(game.facts && { storeFacts: game.facts }),
        price: { amount: game.price * 100, currency: "EUR", fetchedAt: now },
      };
      return [id, { ...item, preview }];
    }),
  );
  return toBackup({
    ...state,
    items,
    settings: { ...state.settings, activeBoardId },
  });
}

const topBar = (page: Page) => page.getByRole("banner");
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Search cards" });
const filterButton = (page: Page) =>
  topBar(page).getByRole("button", { name: /^Filter / });
const dropdown = (page: Page) =>
  page.getByRole("group", { name: "Filters", exact: true });
const field = (page: Page, name: string) =>
  dropdown(page).getByRole("radiogroup", { name, exact: true });
const choose = (page: Page, name: string, choice: string) =>
  field(page, name).getByText(choice, { exact: true }).click();
/** The Board's chips: no test here filters a Pile. */
const chips = (page: Page) =>
  page.getByRole("group", { name: "Active filters" });
const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const cards = (page: Page, title: string) =>
  list(page, title).locator(".cards > .card");
const titles = (page: Page, title: string) =>
  cards(page, title).locator(".title");
const count = (page: Page, title: string) =>
  list(page, title).locator("header .count");
const total = (page: Page, title: string) =>
  list(page, title).locator("header .total");

async function expectAll(page: Page): Promise<void> {
  await expect(titles(page, "Next")).toHaveText(NEXT_TITLES);
  await expect(titles(page, "Later")).toHaveText(LATER_TITLES);
}

async function openBoard(page: Page, name: string): Promise<void> {
  await boardPicker(page).click();
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** The games with a demo that aren't released. */
async function filterDemos(page: Page): Promise<void> {
  await filterButton(page).click();
  await choose(page, "Has demo", "Include");
  await choose(page, "Released", "Exclude");
  await page.keyboard.press("Escape");
  await expect(dropdown(page)).toBeHidden();
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Delta"]);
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
  await expectAll(page);
});

test("the filter hides Cards in every List, with counts and totals of those shown, and one click clears it", async ({
  page,
}) => {
  await expect(count(page, "Next")).toHaveText("(4)");
  await expect(total(page, "Next")).toHaveText(/15[.,]00/);
  await filterButton(page).click();
  // Only what some Item on the Board has data for.
  await expect(dropdown(page).getByRole("radiogroup")).toHaveCount(3);
  await expect(field(page, "Has demo")).toHaveAccessibleDescription(
    "4 have it",
  );
  await choose(page, "Released", "Exclude");
  // No data is no reason to hide: Foxtrot and the note stay.
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Bravo", "Delta"]);
  await expect(titles(page, "Later")).toHaveText(LATER_TITLES);
  await expect(count(page, "Next")).toHaveText("(3/4)");
  await expect(count(page, "Next")).toHaveAttribute(
    "title",
    "Total of the 3 of 4 Cards the filters show",
  );
  await expect(total(page, "Next")).toHaveText(/11[.,]00/);

  await choose(page, "Has demo", "Include");
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Delta"]);
  await expect(titles(page, "Later")).toHaveText(["Echo"]);
  await page.keyboard.press("Escape");
  await expect(chips(page).getByRole("button")).toHaveText([
    /^Not: Released/,
    /^Has demo/,
    "Clear filters",
  ]);
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expectAll(page);
  await expect(count(page, "Next")).toHaveText("(4)");
  await expect(chips(page)).toHaveCount(0);
  await expect(filterButton(page)).toBeFocused();
});

test("the search and the filter apply together, and the tooltip names what hides Cards", async ({
  page,
}) => {
  await filterDemos(page);
  await search(page).fill("alpha");
  await expect(titles(page, "Next")).toHaveText(["Alpha"]);
  await expect(count(page, "Next")).toHaveAttribute(
    "title",
    "Total of the 1 of 4 Cards the search and the filters show",
  );
  // "a" is in all of Next's titles, so there only the filter hides Cards.
  await search(page).fill("a");
  await expect(count(page, "Next")).toHaveAttribute(
    "title",
    "Total of the 2 of 4 Cards the filters show",
  );
  await search(page).fill("alpha");
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(search(page)).toHaveValue("alpha");
  await expect(titles(page, "Next")).toHaveText(["Alpha"]);
  await expect(count(page, "Next")).toHaveAttribute(
    "title",
    "Total of the 1 of 4 Cards the search shows",
  );
});

test("each Board keeps its own filter after a reload, and one without facts has no button", async ({
  page,
}) => {
  await filterDemos(page);
  await openBoard(page, "Films");
  await expect(titles(page, "Watch")).toHaveText(["A film"]);
  await expect(filterButton(page)).toHaveCount(0);
  await expect(chips(page)).toHaveCount(0);
  await page.reload();
  await expect(titles(page, "Watch")).toHaveText(["A film"]);
  await openBoard(page, "Games");
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Delta"]);
  await expect(filterButton(page)).toHaveText(/\(2\)/);
});

test("a drag in a filtered List leaves the hidden Cards in their order", async ({
  page,
}) => {
  await filterDemos(page);
  // Bravo and Charlie are hidden between the two.
  await dragTo(
    page,
    cards(page, "Later").filter({ hasText: "Echo" }),
    cards(page, "Next").filter({ hasText: "Delta" }),
    "before",
  );
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Echo", "Delta"]);
  await expect(count(page, "Next")).toHaveText("(3/5)");
  await dragTo(
    page,
    cards(page, "Next").filter({ hasText: "Delta" }),
    cards(page, "Next").filter({ hasText: "Alpha" }),
    "before",
  );
  await expect(titles(page, "Next")).toHaveText(["Delta", "Alpha", "Echo"]);
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(titles(page, "Next")).toHaveText([
    "Delta",
    "Alpha",
    "Bravo",
    "Charlie",
    "Echo",
  ]);
});

test("finding a Placed Item's Card clears a filter that hides it, and no other", async ({
  page,
}) => {
  await filterDemos(page);
  const panel = page.getByRole("complementary", { name: "Piles" });
  await panel.getByRole("button", { name: /^Wishlist/ }).click();
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const row = (title: string) =>
    panel.locator(".items > .item").filter({ hasText: title });

  await row("Delta").click();
  await expect(cards(page, "Next").nth(1)).toHaveClass(/found/);
  await expect(chips(page)).toBeVisible();

  await row("Bravo").click();
  await expect(chips(page)).toHaveCount(0);
  await expectAll(page);
  await expect(cards(page, "Next").nth(1)).toHaveClass(/found/);
  await expect(cards(page, "Next").nth(1)).toBeFocused();
});

test("once the Filter button is gone, the Board's name takes the focus", async ({
  page,
}) => {
  await filterDemos(page);
  for (const title of ["Next", "Later"]) {
    await page.getByRole("button", { name: `List menu: ${title}` }).click();
    await page.getByRole("button", { name: "Delete list…" }).click();
    await page.getByRole("button", { name: "Move to Piles" }).click();
    await expect(list(page, title)).toHaveCount(0);
  }
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(filterButton(page)).toHaveCount(0);
  await expect(boardPicker(page)).toBeFocused();
});

test("a filter is undone, and one the arrow keys chose in one step", async ({
  page,
}) => {
  const demo = (choice: string) =>
    field(page, "Has demo").getByRole("radio", { name: choice });
  await filterButton(page).click();
  await choose(page, "Released", "Exclude");
  await page.keyboard.press("Tab");
  await expect(demo("Off")).toBeFocused();
  // Through Include.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(demo("Exclude")).toBeChecked();
  await expect(titles(page, "Next")).toHaveText(["Bravo"]);
  await page.keyboard.press("Control+z");
  await expect(demo("Off")).toBeChecked();
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Bravo", "Delta"]);

  // Each click is a step of its own.
  await choose(page, "Has demo", "Include");
  await choose(page, "Has demo", "Exclude");
  await page.keyboard.press("Control+z");
  await expect(demo("Include")).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(demo("Off")).toBeChecked();

  await page.keyboard.press("Escape");
  await chips(page).getByRole("button", { name: "Clear filters" }).click();
  await expectAll(page);
  await page.keyboard.press("Control+z");
  await expect(titles(page, "Next")).toHaveText(["Alpha", "Bravo", "Delta"]);
});

test("in a narrow window the button doesn't make the top bar taller", async ({
  page,
}) => {
  await filterDemos(page);
  const height = async () => (await topBar(page).boundingBox())!.height;
  const wide = await height();
  // Just over the phone layout's width.
  await page.setViewportSize({ width: 660, height: 800 });
  await expect(filterButton(page)).toBeInViewport({ ratio: 1 });
  expect(await height()).toBe(wide);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test("the button and its dropdown show whole", async ({ page }) => {
    const width = page.viewportSize()!.width;
    const button = (await filterButton(page).boundingBox())!;
    // The Board's name isn't cut to make room for it.
    const name = topBar(page).getByRole("button", { name: "Games" }).first();
    expect(
      await name.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    await filterButton(page).tap();
    const box = (await dropdown(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await field(page, "Has demo").getByText("Include").tap();
    await expect(titles(page, "Next")).toHaveText([
      "Alpha",
      "Charlie",
      "Delta",
    ]);
  });
});
