import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type CardColor,
  type Context,
  type Id,
  type Operation,
  type SourceRow,
} from "@sortpile/core";
import { expect, test, type Page } from "@playwright/test";

/**
 * User flows of U46: the marks of the Piles that hold a Card's Item or a Duplicate of it (SPEC §5.6.4).
 * Each test restores a Backup whose Board "Mixed" has the List "Next", with a Card of each kind below.
 */

const url = (name: string) => `https://example.com/${name}`;
const row = (name: string, title: string, rating = 90): SourceRow => ({
  targetUrl: url(name),
  preview: {
    title,
    site: "Steam",
    rating,
    price: {
      amount: 1249,
      currency: "EUR",
      originalAmount: 2499,
      fetchedAt: Date.UTC(2026, 0, 1),
    },
    ...(name === "long" && {
      site: "Goodreads",
      authors: ["Frank Herbert", "Brian Herbert"],
      releaseDate: "1965",
    }),
    imageUrl: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#456"/></svg>')}`,
  },
});

/** The Sources, in the panel's order after My pile, with their rows and Pile colours. */
const SOURCES: readonly [string, CardColor | null, readonly SourceRow[]][] = [
  [
    "Wishlist",
    "blue",
    [row("one", "In one Pile"), row("three", "In three Piles")],
  ],
  [
    "GOG library",
    "purple",
    [row("three", "In three Piles"), row("long", "A book with long facts")],
  ],
  [
    "Humble",
    "orange",
    [row("three", "In three Piles"), row("five", "In five Piles")],
  ],
  ["Diary", "#d8ffd0", [row("five", "In five Piles")]],
  [
    "Library",
    null,
    [row("five", "In five Piles"), row("long", "A book with long facts")],
  ],
  [
    "Old list",
    "red",
    [row("five", "In five Piles"), row("long", "A book with long facts")],
  ],
];

function backup(): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("u46"), now: () => time++ };
  let state = emptyState();
  const run = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  for (const [name, color, rows] of SOURCES) {
    run({
      kind: "addSource",
      source: { kind: "fake", name, config: {} },
      rows,
    });
    const id = Object.values(state.sources).find((s) => s.name === name)!.id;
    if (color !== null) run({ kind: "setPileColor", pileId: id, color });
  }
  const boardId = run({ kind: "createBoard", name: "Mixed" })[0]!;
  const listId = run({ kind: "addList", boardId, title: "Next" })[0]!;
  const place = (name: string, source: string) => {
    const from = Object.values(state.sources).find((s) => s.name === source)!;
    const itemId = from.itemIds.find(
      (id) => state.items[id]!.targetUrl === url(name),
    )!;
    const index = state.lists[listId]!.cardIds.length;
    run({ kind: "placeItem", itemId, listId, index });
  };
  place("one", "Wishlist");
  // Not the first in the panel's order, but the Item's own Pile.
  place("three", "GOG library");
  place("five", "Humble");
  // Black, so that its text and marks are white.
  run({
    kind: "editCard",
    cardId: state.lists[listId]!.cardIds.at(-1)!,
    color: "#000000",
  });
  place("long", "Library");
  run({ kind: "addItemsFromLines", text: "Plain text", listId });
  // The Item of the first Card is on the Board twice, as a List that came from another Board brings it (§3.4).
  const otherId = run({ kind: "createBoard", name: "Other" })[0]!;
  const later = run({ kind: "addList", boardId: otherId, title: "Later" })[0]!;
  const one = state.cards[state.lists[listId]!.cardIds[0]!]!.itemId;
  run({ kind: "placeItem", itemId: one, listId: later, index: 0 });
  const broken = run({
    kind: "addItemsFromLines",
    text: url("broken"),
    listId,
  })[0]!;
  run({ kind: "placeItem", itemId: broken, listId: later, index: 1 });
  run({ kind: "moveListToBoard", listId: later, toBoardId: boardId });
  return toBackup(state);
}

async function restore(page: Page, text = backup()): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "marks.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  const dialog = page.getByRole("dialog", { name: "Restore backup" });
  await dialog.getByRole("button", { name: "Replace all data" }).click();
  await expect(dialog).toBeHidden();
}

const list = (page: Page) =>
  page.getByRole("region", { name: "Next", exact: true });
const card = (page: Page, title: string) =>
  list(page).locator(".card", { hasText: title });
const marks = (page: Page, title: string) => card(page, title).locator(".mark");
const names = (page: Page, title: string) =>
  card(page, title).locator(".piles");
/** The tooltips of a Card's marks, in order. */
const tooltips = (page: Page, title: string) =>
  marks(page, title).evaluateAll((all) =>
    all.map((mark) => mark.getAttribute("title")),
  );

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 720 });
  // A page with no preview to give.
  await page.route("**/api/previews", (route) =>
    route.fulfill({
      json: { previews: { [url("broken")]: { error: "Unknown" } } },
    }),
  );
  await restore(page);
});

test("a Card shows a mark for each Pile, in its colour, each naming every Pile, the Item's own first", async ({
  page,
}) => {
  await expect(marks(page, "In one Pile")).toHaveCount(1);
  await expect(marks(page, "In one Pile")).toHaveAttribute(
    "title",
    "In Wishlist",
  );
  expect(await tooltips(page, "In three Piles")).toEqual(
    Array(3).fill("In GOG library\nDuplicate in Wishlist\nDuplicate in Humble"),
  );
  await expect(names(page, "In three Piles")).toHaveAccessibleName(
    "In GOG library. Duplicates in Wishlist, Humble.",
  );
  // Four Piles in all, one more than there are marks.
  expect(await tooltips(page, "In five Piles")).toEqual(
    Array(3).fill(
      "In Humble\nDuplicate in Diary\nDuplicate in Library\nDuplicate in Old list",
    ),
  );

  // As `theme.css` has them: purple, blue and orange.
  for (const [index, color] of [
    "rgb(138, 79, 201)",
    "rgb(47, 111, 214)",
    "rgb(184, 92, 0)",
  ].entries()) {
    const mark = marks(page, "In three Piles").nth(index);
    await expect(mark).toHaveCSS("background-color", color);
    // Without its mask it would be a plain square.
    await expect(mark).toHaveCSS("mask-image", /^url\(.*svg/);
  }
  // The control, which shows on hover, leaves the mark at the end of the title's line free.
  await card(page, "Plain text").hover();
  const mark = (await marks(page, "Plain text").boundingBox())!;
  const control = (await card(page, "Plain text")
    .getByRole("button", { name: "Move to Pile" })
    .boundingBox())!;
  expect(mark.x + mark.width).toBeLessThanOrEqual(control.x);
  // My pile has no colour: the muted text's.
  await expect(marks(page, "Plain text")).toHaveCSS(
    "background-color",
    "rgb(87, 87, 87)",
  );
});

test("where the system sets the colours, the marks have its text's, on a custom Card colour too", async ({
  page,
}) => {
  const first = marks(page, "In five Piles").first();
  await expect(first).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.emulateMedia({ forcedColors: "active" });
  await expect(first).toHaveCSS("background-color", "rgb(0, 0, 0)");
});

test("a renamed Pile and a Checked Card change the marks", async ({ page }) => {
  const panel = page.getByRole("complementary", { name: "Piles" });
  await panel.getByRole("button", { name: /^Wishlist/ }).click();
  await page.getByRole("button", { name: "Pile menu: Wishlist" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Wanted");
  await page.keyboard.press("Enter");
  await expect(marks(page, "In one Pile")).toHaveAttribute(
    "title",
    "In Wanted",
  );
  await card(page, "In one Pile").focus();
  await page.keyboard.press("Space");
  await expect(marks(page, "In one Pile")).not.toHaveCSS(
    "background-color",
    "rgb(47, 111, 214)",
  );
});

test("a Card gets no line of its own for its marks", async ({ page }) => {
  const height = async (title: string) =>
    (await card(page, title).boundingBox())!.height;
  const titles = [
    "In one Pile",
    "In three Piles",
    "In five Piles",
    "Plain text",
  ];
  const all = () => Promise.all(titles.map(height));
  const before = await all();
  const long = await height("A book");
  await page.addStyleTag({
    content: ".card .piles { display: none !important }",
  });
  expect(await all()).toEqual(before);
  expect(long).toBe(await height("A book"));
});

test("the compact face shows no Pile marks, but ⧉ for an Item twice on the Board", async ({
  page,
}) => {
  const twice = card(page, "In one Pile").locator(".repeated");
  await expect(twice).toHaveAttribute("title", "also on this Board, in: Later");
  await expect(list(page).locator(".repeated")).toHaveCount(2);
  await expect(card(page, "example.com/broken")).toContainText("no preview");
  await page.getByRole("checkbox", { name: "Compact" }).check();
  await expect(twice).toBeVisible();
  const box = (await names(page, "In three Piles").boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(1);
  // Still named for a screen reader.
  await expect(card(page, "In one Pile")).toHaveAccessibleDescription(
    /In Wishlist/,
  );
  // One line each, also for a Card whose "no preview" is hidden here beside ⧉.
  const heights = await list(page)
    .locator(".card")
    .evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
});

test("the Card editor names every Pile, as a phone has no tooltips", async ({
  page,
}) => {
  await card(page, "In five Piles").dblclick();
  await expect(
    page
      .getByRole("dialog", { name: "Edit card" })
      .getByText("In Humble. Duplicates in Diary, Library, Old list"),
  ).toBeVisible();
});
